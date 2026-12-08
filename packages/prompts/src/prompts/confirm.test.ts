import { Writable } from "node:stream";

import { createPromptIO, renderPrompt } from "@crustjs/testing/interactive";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { confirm } from "./confirm.ts";
import type { ConfirmOptions } from "./confirm.ts";
import { nonTTYIO, tick } from "./test-helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Default value
// ────────────────────────────────────────────────────────────────────────────

describe("confirm — default value", () => {
	it("uses default: false when specified", async () => {
		const prompt = renderPrompt(confirm, {
			message: "Continue?",
			default: false,
		});

		await tick();
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Toggle behavior
// ────────────────────────────────────────────────────────────────────────────

describe("confirm — toggle", () => {
	it("left arrow toggles value", async () => {
		const prompt = renderPrompt(confirm, { message: "Continue?" });

		await tick();
		// Default is true, left should toggle to false
		prompt.keys("left", "return");

		const result = await prompt.answer;
		expect(result).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Custom labels
// ────────────────────────────────────────────────────────────────────────────

describe("confirm — custom labels", () => {
	it("shows selected custom label on submit", async () => {
		const prompt = renderPrompt(confirm, {
			message: "Proceed?",
			active: "Accept",
			inactive: "Reject",
			default: false,
		});

		await tick();
		prompt.keys("y", "return");

		await prompt.answer;
		expect(prompt.screen()).toBe("✓ Proceed? Accept");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Rendering
// ────────────────────────────────────────────────────────────────────────────

describe("confirm — rendering", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("renders submitted answer on confirm", async () => {
		const prompt = renderPrompt(confirm, { message: "Continue?" });

		await tick();
		prompt.keys("n", "return");

		await prompt.answer;
		expect(prompt.screen()).toBe("✓ Continue? No");
	});

	it("draws a partial theme's slot and keeps the default for the rest", async () => {
		// A TTY output and no color variables: the default slots color, so the raw bytes show them.
		for (const name of ["FORCE_COLOR", "NO_COLOR", "COLORTERM", "TERM"]) {
			vi.stubEnv(name, undefined);
		}
		let raw = "";
		const output = Object.assign(
			new Writable({
				write(chunk: Buffer | string, _encoding, callback) {
					raw += chunk.toString();
					callback();
				},
			}),
			{ isTTY: true, columns: 80 },
		);
		const harness = createPromptIO();
		const answer = confirm(
			{ message: "Continue?", theme: { prefix: () => "[CALL]" } },
			{ input: harness.io.input, output },
		);

		await tick();
		harness.keys("return");
		await answer;
		expect(raw).toContain("[CALL]");
		expect(raw).toContain("\u001b[1mContinue?\u001b[22m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// No message
// ────────────────────────────────────────────────────────────────────────────

describe("confirm — no message", () => {
	it("renders default message before and after submission", async () => {
		const prompt = renderPrompt(confirm, {});

		await tick();
		expect(prompt.screen()).toContain("Are you sure?");
		expect(prompt.screen()).not.toContain("undefined");
		expect(prompt.screen()).toContain("Yes");
		expect(prompt.screen()).toContain("No");

		prompt.keys("return");
		const result = await prompt.answer;
		expect(result).toBe(true);
		expect(prompt.screen()).toContain("Are you sure?");
		expect(prompt.screen()).not.toContain("undefined");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Non-TTY behavior
// ────────────────────────────────────────────────────────────────────────────

function nonTTY(options: ConfirmOptions): Promise<boolean> {
	return confirm(options, nonTTYIO());
}

describe("confirm — non-TTY", () => {
	it("returns explicit default value in non-TTY environment", async () => {
		const result = await nonTTY({
			message: "Continue?",
			default: false,
		});

		expect(result).toBe(false);
	});

	it("throws NonInteractiveError when no explicit default in non-TTY", async () => {
		await expect(nonTTY({ message: "Continue?" })).rejects.toThrow("interactive terminal");
	});

	it("prefers initial over default in non-TTY environment", async () => {
		const result = await nonTTY({
			message: "Continue?",
			initial: true,
			default: false,
		});

		expect(result).toBe(true);
	});
});
