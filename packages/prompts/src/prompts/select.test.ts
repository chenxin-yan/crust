import { renderPrompt } from "@crustjs/testing/interactive";
import { describe, expect, it } from "vite-plus/test";

import { select } from "./select.ts";
import type { SelectOptions } from "./select.ts";
import { nonTTYIO, tick } from "./test-helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Default cursor position
// ────────────────────────────────────────────────────────────────────────────

describe("select — default value", () => {
	it("sets initial cursor to matching default value", async () => {
		const prompt = renderPrompt(select, {
			message: "Pick a color",
			choices: ["red", "green", "blue"],
			default: "green",
		});

		await tick();
		// Submit immediately — should select "green" (cursor at index 1)
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("green");
	});

	it("preserves an array-valued choice as one default", async () => {
		const defaultValue = ["green"] as const;
		const prompt = renderPrompt(select, {
			message: "Pick a color",
			choices: [
				{ label: "Red", value: ["red"] as const },
				{ label: "Green", value: defaultValue },
			],
			default: defaultValue,
		});

		await tick();
		prompt.keys("return");

		expect(await prompt.answer).toBe(defaultValue);
	});

	it("defaults cursor to first item when default value is not found", async () => {
		const prompt = renderPrompt(select, {
			message: "Pick a color",
			choices: ["red", "green", "blue"],
			default: "yellow",
		});

		await tick();
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("red");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Arrow key navigation
// ────────────────────────────────────────────────────────────────────────────

describe("select — navigation", () => {
	it.each([
		["j moves cursor down (vim)", undefined, "j", "b"],
		["k moves cursor up (vim)", "c", "k", "b"],
		["wraps to last item when moving up from first", undefined, "up", "c"],
	] as const)("%s", async (_title, defaultValue, key, expected) => {
		const prompt = renderPrompt(select, {
			message: "Pick",
			choices: ["a", "b", "c"],
			default: defaultValue,
		});

		await tick();
		prompt.keys(key, "return");

		expect(await prompt.answer).toBe(expected);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Choice normalization
// ────────────────────────────────────────────────────────────────────────────

describe("select — choice types", () => {
	it("handles object choices with hints", async () => {
		const prompt = renderPrompt(select, {
			message: "Pick a port",
			choices: [
				{ label: "HTTP", value: 80 },
				{ label: "HTTPS", value: 443, hint: "recommended" },
			],
		});

		await tick();
		// Verify hint text is rendered
		expect(prompt.screen()).toContain("recommended");

		prompt.keys("return");
		await prompt.answer;
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Rendering
// ────────────────────────────────────────────────────────────────────────────

describe("select — rendering", () => {
	it("renders submitted answer on confirm", async () => {
		const prompt = renderPrompt(select, {
			message: "Pick a fruit",
			choices: ["apple", "banana", "cherry"],
		});

		await tick();
		prompt.keys("down", "return");

		await prompt.answer;
		expect(prompt.screen()).toBe("✓ Pick a fruit banana");
	});
});

describe("select — cancel", () => {
	it("draws the cancelled state with the message on Ctrl+C", async () => {
		const prompt = renderPrompt(select, { message: "Pick a fruit", choices: ["apple", "banana"] });

		await tick();
		prompt.keys("ctrl+c");

		await expect(prompt.answer).rejects.toMatchObject({ name: "AbortError" });
		expect(prompt.screen()).toBe("✗ Pick a fruit");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Viewport scrolling
// ────────────────────────────────────────────────────────────────────────────

describe("select — viewport scrolling", () => {
	it("limits visible choices to maxVisible and shows a scroll-down indicator", async () => {
		const choices = Array.from({ length: 20 }, (_, i) => `item-${i}`);
		const prompt = renderPrompt(select, {
			message: "Pick",
			choices,
			maxVisible: 5,
		});

		await tick();
		expect(prompt.screen()).toContain("item-0");
		expect(prompt.screen()).toContain("item-4");
		expect(prompt.screen()).not.toContain("item-5");
		expect(prompt.screen()).toContain("...");

		prompt.keys("return");
		await prompt.answer;
	});

	it("scrolls down when navigating past visible items", async () => {
		const choices = Array.from({ length: 10 }, (_, i) => `item-${i}`);
		const prompt = renderPrompt(select, {
			message: "Pick",
			choices,
			maxVisible: 3,
		});

		await tick();
		prompt.keys("down", "down", "down");
		await tick();

		expect(prompt.screen()).toContain("item-3");

		prompt.keys("return");
		const result = await prompt.answer;
		expect(result).toBe("item-3");
	});

	it("does not show scroll indicators when all items fit", async () => {
		const prompt = renderPrompt(select, {
			message: "Pick",
			choices: ["a", "b", "c"],
			maxVisible: 10,
		});

		await tick();
		// With only 3 items and maxVisible=10, no scroll indicators
		// Count "..." occurrences — should not appear as a scroll indicator line
		const lines = prompt.screen().split("\n");
		const scrollLines = lines.filter((l) => l.trim() === "...");
		expect(scrollLines.length).toBe(0);

		prompt.keys("return");
		await prompt.answer;
	});
});

// ────────────────────────────────────────────────────────────────────────────
// No message
// ────────────────────────────────────────────────────────────────────────────

describe("select — no message", () => {
	it("renders default message before and after submission", async () => {
		const prompt = renderPrompt(select, {
			choices: ["a", "b", "c"],
		});

		await tick();
		expect(prompt.screen()).toContain("Pick an option");
		expect(prompt.screen()).not.toContain("undefined");
		expect(prompt.screen()).toContain("a");

		prompt.keys("return");
		const result = await prompt.answer;
		expect(result).toBe("a");
		expect(prompt.screen()).toContain("Pick an option");
		expect(prompt.screen()).not.toContain("undefined");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Non-TTY behavior
// ────────────────────────────────────────────────────────────────────────────

function nonTTY<T>(options: SelectOptions<T>): Promise<T> {
	// No explicit type arg: pins that generic pass-through wrappers still
	// resolve to the generic overload and return Promise<T>.
	return select(options, nonTTYIO());
}

describe("select — non-TTY", () => {
	it("returns default value in non-TTY environment", async () => {
		const result = await nonTTY({
			message: "Pick",
			choices: ["a", "b", "c"],
			default: "b",
		});

		expect(result).toBe("b");
	});
});
