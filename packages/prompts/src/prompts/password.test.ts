import { Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";

import { createPromptIO, renderPrompt } from "@crustjs/testing/interactive";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { password } from "./password.ts";
import { tick } from "./test-helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Masked rendering
// ────────────────────────────────────────────────────────────────────────────

describe("password — masked rendering", () => {
	it("renders one mask character per code point", async () => {
		const prompt = renderPrompt(password, { message: "Password?" });

		await tick();
		prompt.type("😀😀");
		await tick();
		prompt.keys("left");
		await tick();

		expect(prompt.screen()).toBe("┃ Password?\n  *│*");

		prompt.keys("return");
		expect(await prompt.answer).toBe("😀😀");
	});

	it("supports custom mask character", async () => {
		const prompt = renderPrompt(password, { message: "Password?", mask: "●" });

		await tick();
		prompt.type("xy");
		await tick();

		expect(prompt.screen()).toContain("●");

		prompt.keys("return");
		const result = await prompt.answer;
		expect(result).toBe("xy");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// No message
// ────────────────────────────────────────────────────────────────────────────

describe("password — no message", () => {
	it("renders default message before and after submission", async () => {
		const prompt = renderPrompt(password, {});

		await tick();
		expect(prompt.screen()).toContain("Enter a password");
		expect(prompt.screen()).not.toContain("undefined");

		prompt.type("sec");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("sec");
		expect(prompt.screen()).toContain("Enter a password");
		expect(prompt.screen()).not.toContain("undefined");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Secrecy — raw value never appears in rendered output
// ────────────────────────────────────────────────────────────────────────────
//
// Inspect every write, not just the final fake screen: a later masked repaint
// must not hide a transient leak. Validator messages here contain no secret.

describe("password — secrecy", () => {
	// None occurs in prompt chrome, validation messages, or emitted ANSI controls.
	const SECRET = "qzxvjk";

	function recordedIO() {
		const harness = createPromptIO();
		let transcript = "";
		const output = Object.assign(
			new Writable({
				write(chunk: Buffer | string, _encoding, callback) {
					const text = chunk.toString();
					transcript += text;
					harness.io.output.write(text);
					callback();
				},
			}),
			{ columns: 80, isTTY: true },
		);
		return {
			...harness,
			io: { input: harness.io.input, output },
			assertSecretAbsent() {
				for (const char of SECRET) {
					expect(transcript).not.toContain(char);
					expect(stripVTControlCharacters(transcript)).not.toContain(char);
				}
			},
		};
	}

	it("never renders the raw value while typing or after submission", async () => {
		const prompt = recordedIO();
		const answer = password({ message: "Password?" }, prompt.io);

		await tick();
		for (const ch of SECRET) {
			prompt.type(ch);
			await tick();
			prompt.assertSecretAbsent();
		}
		prompt.keys("return");
		expect(await answer).toBe(SECRET);
		expect(prompt.screen()).toBe("✓ Password? ****");
		prompt.assertSecretAbsent();
	});

	it("never renders the raw value when schema validation rejects", async () => {
		const prompt = recordedIO();
		const answer = password(
			{
				message: "Password?",
				schema: z
					.string()
					.min(12, "too short")
					.transform((value) => `parsed:${value}`),
			},
			prompt.io,
		);

		await tick();
		for (const ch of SECRET) {
			prompt.type(ch);
			await tick();
			prompt.assertSecretAbsent();
		}
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("too short");
		prompt.assertSecretAbsent();

		// Resolve the prompt cleanly with a long-enough valid value.
		for (let i = 0; i < SECRET.length; i++) {
			prompt.keys("backspace");
		}
		prompt.type(SECRET.repeat(2));
		prompt.keys("return");
		expect(await answer).toBe(`parsed:${SECRET.repeat(2)}`);
		expect(prompt.screen()).toBe("✓ Password? ****");
		prompt.assertSecretAbsent();
	});
});
