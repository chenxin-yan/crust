import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { NonInteractiveError } from "../core/renderer.ts";
import { createPromptIO, renderPrompt } from "../testing.ts";
import { confirm } from "./confirm.ts";
import type { ConfirmOptions } from "./confirm.ts";
import { nonTTYIO, tick } from "./test-helpers.ts";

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

describe("confirm — toggle", () => {
	it("left arrow toggles value", async () => {
		const prompt = renderPrompt(confirm, { message: "Continue?" });

		await tick();
		prompt.keys("left", "return");

		const result = await prompt.answer;
		expect(result).toBe(false);
	});
});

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
		vi.stubEnv("FORCE_COLOR", "1");
		const harness = createPromptIO();
		const write = vi.spyOn(harness.io.output, "write");
		const answer = confirm({ message: "Continue?", theme: { prefix: () => "[CALL]" } }, harness.io);

		await tick();
		expect(write).toHaveBeenCalledWith(
			expect.stringContaining("[CALL] \u001b[1mContinue?\u001b[22m"),
		);
		harness.keys("return");
		await answer;
	});
});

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

function nonTTY(options: ConfirmOptions): Promise<boolean> {
	return confirm(options, nonTTYIO());
}

describe("confirm — non-TTY", () => {
	it.each([true, false, undefined])("rejects with default %s", async (value) => {
		await expect(nonTTY({ default: value })).rejects.toThrow(NonInteractiveError);
	});

	it("preserves an already aborted signal's reason", async () => {
		const reason = new Error("cancelled");
		const io = { ...nonTTYIO(), signal: AbortSignal.abort(reason) };
		await expect(confirm({ default: true }, io)).rejects.toBe(reason);
	});

	it("accepts an explicit no even when yes is preselected", async () => {
		expect(await nonTTY({ initial: false, default: true })).toBe(false);
	});
});
