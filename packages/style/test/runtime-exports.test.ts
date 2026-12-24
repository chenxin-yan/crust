import { afterEach, expect, it, vi } from "vite-plus/test";

import { bold, createStyle, pipe, red } from "../src/index.ts";

const originalStdoutIsTTY = process.stdout.isTTY;

afterEach(() => {
	vi.unstubAllEnvs();
	Object.defineProperty(process.stdout, "isTTY", {
		configurable: true,
		value: originalStdoutIsTTY,
	});
});

it.each([
	{ isTTY: true, ansi: true, colors: true },
	{ isTTY: true, noColor: "1", ansi: true, colors: false },
	{ isTTY: true, term: "dumb", ansi: false, colors: false },
	{ isTTY: false, ansi: false, colors: false },
	{ isTTY: false, forceColor: "1", noColor: "1", ansi: true, colors: true },
	{ isTTY: true, forceColor: "0", ansi: false, colors: false },
])(
	"bare functions and stored pipes use live stdout settings: %j",
	({ isTTY, noColor, forceColor, term, ansi, colors }) => {
		const error = pipe(red, bold);
		vi.stubEnv("NO_COLOR", noColor);
		vi.stubEnv("FORCE_COLOR", forceColor);
		vi.stubEnv("TERM", term);
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: isTTY });

		expect(bold(42)).toBe(ansi ? "\u001b[1m42\u001b[22m" : "42");
		expect(red`count: ${42}`).toBe(colors ? "\u001b[31mcount: 42\u001b[39m" : "count: 42");
		const failed = colors ? "\u001b[31mfailed\u001b[39m" : "failed";
		expect(error("failed")).toBe(ansi ? `\u001b[1m${failed}\u001b[22m` : failed);
		for (const style of [bold, red, error, createStyle()(error)]) {
			expect(style(null)).toBe("");
			expect(style(undefined)).toBe("");
			expect(style("")).toBe("");
		}
	},
);
