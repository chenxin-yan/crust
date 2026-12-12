import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createStyle, style } from "./create-style.ts";
import { bold, red } from "./index.ts";

const originalStdoutIsTTY = process.stdout.isTTY;

beforeEach(() => {
	// Ambient NO_COLOR/FORCE_COLOR (e.g. CI runners) must not leak into the
	// auto ladder. afterEach still restores the ambient values.
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", undefined);
	vi.stubEnv("COLORTERM", undefined);
	vi.stubEnv("TERM", undefined);
});
afterEach(() => {
	vi.unstubAllEnvs();
	Object.defineProperty(process.stdout, "isTTY", {
		configurable: true,
		value: originalStdoutIsTTY,
	});
});

const always = createStyle({ mode: "always" });

// ────────────────────────────────────────────────────────────────────────────
// Depth-aware fg / bg on style instances
// ────────────────────────────────────────────────────────────────────────────

/** Build an `auto`-mode style with all capability inputs explicitly set. */
function autoStyle(overrides: {
	term?: string | undefined;
	colorTerm?: string | undefined;
	isTTY?: boolean;
}) {
	return createStyle({
		mode: "auto",
		output: { isTTY: overrides.isTTY ?? true },
		overrides: {
			noColor: undefined,
			forceColor: undefined,
			colorTerm: overrides.colorTerm,
			term: overrides.term,
		},
	});
}

describe("createStyle — colorDepth introspection", () => {
	it('reflects "truecolor" in always mode', () => {
		const s = createStyle({ mode: "always" });
		expect(s.colorDepth).toBe("truecolor");
		expect(s.colorsEnabled).toBe(true);
	});

	it('reflects "none" in never mode', () => {
		const s = createStyle({ mode: "never" });
		expect(s.colorDepth).toBe("none");
		expect(s.colorsEnabled).toBe(false);
	});
});

describe("createStyle — fg/bg emit format matching colorDepth", () => {
	it("exposes dynamic chain pairs at the configured depth", () => {
		const chain = autoStyle({ term: "xterm-256color" }).fg("#ff0000");
		expect(chain.open).toBe("\u001b[38;5;196m");
		expect(`${chain.open}text${chain.close}`).toBe(chain("text"));
		expect(createStyle({ mode: "never" }).fg("#ff0000").open).toBe("");
	});

	it('bg emits a real 16-color background SGR when capability is "16"', () => {
		// `#00ff88` quantizes to bright cyan (`96` fg → `106` bg) under the
		// standard half-channel bucketing (b=0x88=136 rounds to 1).
		const out = autoStyle({}).bg("text", "#00ff88");
		expect(out).toBe("\u001b[106mtext\u001b[49m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// createStyle — always mode
// ────────────────────────────────────────────────────────────────────────────

describe("createStyle — always mode", () => {
	const s = createStyle({ mode: "always" });

	it("last color in chain takes precedence", () => {
		expect(s.red.blue("text")).toBe("\u001b[31m\u001b[34mtext\u001b[39m\u001b[31m\u001b[39m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// createStyle — never mode
// ────────────────────────────────────────────────────────────────────────────

describe("createStyle — never mode", () => {
	const s = createStyle({ mode: "never" });

	it("supports chainable styles without ANSI output", () => {
		expect(s.bold.red("text")).toBe("text");
		expect(s.bgBlue.underline("text")).toBe("text");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// createStyle — auto mode with overrides
// ────────────────────────────────────────────────────────────────────────────

describe("createStyle — auto mode with overrides", () => {
	it("disables color when NO_COLOR is set", () => {
		const s = createStyle({
			mode: "auto",
			output: { isTTY: true },
			overrides: { noColor: "1" },
		});
		expect(s.enabled).toBe(true);
		expect(s.colorsEnabled).toBe(false);
		expect(s.bold("text")).toBe("\u001b[1mtext\u001b[22m");
		expect(s.red("text")).toBe("text");
	});

	it("does not disable color when NO_COLOR is empty string", () => {
		const s = createStyle({
			mode: "auto",
			output: { isTTY: true },
			overrides: { noColor: "" },
		});
		expect(s.enabled).toBe(true);
		expect(s.colorsEnabled).toBe(true);
		expect(s.red("text")).toBe("\u001b[31mtext\u001b[39m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// createStyle — dynamic color (truecolor) mode gating
// ────────────────────────────────────────────────────────────────────────────

describe("createStyle — dynamic colors auto mode with truecolor overrides", () => {
	it("disables everything when not a TTY", () => {
		const s = createStyle({
			mode: "auto",
			output: { isTTY: false },
			overrides: {
				noColor: undefined,
				colorTerm: "truecolor",
			},
		});
		expect(s.enabled).toBe(false);
		expect(s.colorsEnabled).toBe(false);
		expect(s.red("text")).toBe("text");
		expect(s.bold("text")).toBe("text");
		expect(s.fg("text", [255, 0, 0])).toBe("text");
	});
});

describe("runtime-aware default exports", () => {
	it("keeps modifiers enabled when NO_COLOR is set", () => {
		vi.stubEnv("NO_COLOR", "1");
		Object.defineProperty(process.stdout, "isTTY", {
			configurable: true,
			value: true,
		});

		expect(bold("text")).toBe("\u001b[1mtext\u001b[22m");
		expect(red("text")).toBe("text");
		expect(style.bold.red("text")).toBe("\u001b[1mtext\u001b[22m");
		expect(style.enabled).toBe(true);
		expect(style.colorsEnabled).toBe(false);
	});

	it("FORCE_COLOR forces colors on — overrides NO_COLOR and non-TTY", () => {
		vi.stubEnv("NO_COLOR", "1");
		vi.stubEnv("FORCE_COLOR", "3");
		Object.defineProperty(process.stdout, "isTTY", {
			configurable: true,
			value: false,
		});

		expect(red("text")).toBe("\u001b[31mtext\u001b[39m");
		expect(style.colorsEnabled).toBe(true);
	});

	it("FORCE_COLOR=0 forces all ANSI off — overrides TTY", () => {
		vi.stubEnv("FORCE_COLOR", "0");
		Object.defineProperty(process.stdout, "isTTY", {
			configurable: true,
			value: true,
		});

		expect(red("text")).toBe("text");
		expect(bold("text")).toBe("text");
		expect(style.colorsEnabled).toBe(false);
		expect(style.enabled).toBe(false);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Runtime style — TERM / COLORTERM changes
// ────────────────────────────────────────────────────────────────────────────

describe("runtime style — TERM/COLORTERM changes", () => {
	beforeEach(() => {
		Object.defineProperty(process.stdout, "isTTY", {
			configurable: true,
			value: true,
		});
	});

	it("re-resolves colorDepth when TERM changes", () => {
		vi.stubEnv("COLORTERM", undefined);
		vi.stubEnv("TERM", "xterm-16color");
		expect(style.colorDepth).toBe("16");

		vi.stubEnv("TERM", "xterm-256color");
		expect(style.colorDepth).toBe("256");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Chainable IS AnsiPair
// ────────────────────────────────────────────────────────────────────────────

describe("ChainableStyleFn extends AnsiPair", () => {
	it("composes open/close across a chain (bold.red.bgYellow)", () => {
		const chain = always.bold.red.bgYellow;
		expect(chain.open).toBe("\u001b[1m\u001b[31m\u001b[43m");
		expect(chain.close).toBe("\u001b[49m\u001b[39m\u001b[22m");
	});

	it("copies into a plain AnsiPair via spread", () => {
		const chain = always.bold.fg("#ff0000");
		expect({ ...chain }).toEqual({ open: chain.open, close: chain.close });
		expect(chain.open).toBe("\u001b[1m\u001b[38;2;255;0;0m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Tagged template literals
// ────────────────────────────────────────────────────────────────────────────

describe("ChainableStyleFn — tagged template literals", () => {
	it("interleaves strings and values correctly", () => {
		const ms = 42;
		expect(always.red`build in ${ms}ms`).toBe("\u001b[31mbuild in 42ms\u001b[39m");
	});

	it("supports nested templates with re-opening", () => {
		const out = always.bold`Build ${always.cyan`./dist`} in 42ms`;
		// cyan's close (39) differs from bold's (22), so bold stays open without a re-open.
		expect(out).toBe("\u001b[1mBuild \u001b[36m./dist\u001b[39m in 42ms\u001b[22m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// fg/bg in chain (extension and root)
// ────────────────────────────────────────────────────────────────────────────

describe("fg/bg as chain methods", () => {
	it("can chain after a dynamic color (fg(...).italic.underline)", () => {
		expect(always.fg("rebeccapurple").italic.underline("triple")).toBe(
			"\u001b[38;2;102;51;153m\u001b[3m\u001b[4mtriple\u001b[24m\u001b[23m\u001b[39m",
		);
	});

	it("style.fg(text, input) still works as direct call (2-arg form)", () => {
		expect(always.fg("text", "#00aaff")).toBe("\u001b[38;2;0;170;255mtext\u001b[39m");
	});

	it("invalid input still throws via the chain root", () => {
		expect(() => always.fg("definitely-not-a-color")).toThrow(TypeError);
		expect(() => always.bold.fg("nope")).toThrow(TypeError);
	});

	it("appended bg snapshots tuple input against later caller mutation", () => {
		const s = createStyle({ mode: "always" });
		const rgb: [number, number, number] = [51, 0, 0];
		const chain = s.bold.bg(rgb);
		rgb[0] = 0;
		rgb[2] = 51;
		const darkRed = "\u001b[1m\u001b[48;2;51;0;0mx\u001b[49m\u001b[22m";
		expect(chain("x")).toBe(darkRed);
		expect(`${chain.open}x${chain.close}`).toBe(darkRed);
		expect(s.bold.bg("#330000")("x")).toBe(darkRed);
		expect(s.bold.bg(rgb)("x")).toBe("\u001b[1m\u001b[48;2;0;0;51mx\u001b[49m\u001b[22m");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Defensive nullish handling
// ────────────────────────────────────────────────────────────────────────────

describe("Defensive nullish handling", () => {
	it("red('') returns '' (no escape codes for empty content)", () => {
		expect(always.red("")).toBe("");
		expect(red("")).toBe("");
	});

	it("chain(undefined) does not crash and returns ''", () => {
		expect(always.bold.red(undefined)).toBe("");
		expect(always.bold.red.bgYellow(null)).toBe("");
	});
});

// ───────────────────────────────────────────────────────────────────────────
// Environment changes — dynamic chains
// ───────────────────────────────────────────────────────────────────────────
//
// Runtime facade chains re-resolve capabilities when called.

describe("environment changes — dynamic chains", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("stored sub-chains re-resolve after an env flip", () => {
		vi.stubEnv("FORCE_COLOR", "3");
		const captured = style.bold.red;
		expect(captured("x")).toBe("\u001b[1m\u001b[31mx\u001b[39m\u001b[22m");
		vi.stubEnv("FORCE_COLOR", "0");
		expect(captured("x")).toBe("x");
		vi.stubEnv("FORCE_COLOR", undefined);
		vi.stubEnv("NO_COLOR", "1");
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true });
		expect(captured("x")).toBe("\u001b[1mx\u001b[22m");
	});

	it("stored dynamic-color chains re-resolve color depth", () => {
		vi.stubEnv("FORCE_COLOR", "3");
		const captured = style.bold.fg("#ff0000");
		expect(captured("x")).toBe("\u001b[1m\u001b[38;2;255;0;0mx\u001b[39m\u001b[22m");
		vi.stubEnv("FORCE_COLOR", "2");
		expect(captured("x")).toBe("\u001b[1m\u001b[38;5;196mx\u001b[39m\u001b[22m");
		expect(captured.open).toBe("\u001b[1m\u001b[38;2;255;0;0m");
		vi.stubEnv("FORCE_COLOR", "0");
		expect(captured("x")).toBe("x");
		vi.stubEnv("FORCE_COLOR", "3");
		expect(captured("x")).toBe("\u001b[1m\u001b[38;2;255;0;0mx\u001b[39m\u001b[22m");
	});
});
