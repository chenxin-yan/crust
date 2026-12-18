import { describe, expect, it } from "vite-plus/test";

import { bg, createStyle, fg } from "./index.ts";
const always = createStyle({ mode: "always" });
const never = createStyle({ mode: "never" });
const ansi16 = createStyle({ overrides: { forceColor: "1" } });
const ansi256 = createStyle({ overrides: { forceColor: "2" } });

describe("fg", () => {
	it("rejects unsupported CSS functional notation", () => {
		for (const input of ["hsl(0, 100%, 50%)", "lab(50% 30 -20)", "color-mix(in srgb, red, blue)"]) {
			expect(() => always(fg(input))("x")).toThrow(TypeError);
		}
	});

	it("accepts `rgb()` strings", () => {
		expect(always(fg("rgb(0, 128, 255)"))("x")).toBe("\u001b[38;2;0;128;255mx\u001b[39m");
		expect(always(fg("rgb(0 128 255)"))("x")).toBe("\u001b[38;2;0;128;255mx\u001b[39m");
	});

	it("rejects mixed rgb() separators", () => {
		for (const input of ["rgb(1, 2 3)", "rgb(1 2, 3)"]) {
			expect(() => always(fg(input))("x")).toThrow(TypeError);
		}
	});

	it("rejects legacy packed, object, alpha, and 8-digit inputs", () => {
		for (const input of [0xff_00_00, { r: 255, g: 0, b: 0 }, [255, 0, 0, 128], "#ff000080"]) {
			// @ts-expect-error — legacy inputs are intentionally unsupported.
			expect(() => always(fg(input))("x")).toThrow(TypeError);
		}
	});

	it("throws TypeError with quoted input embedded in message", () => {
		expect(() => always(fg("bogus"))("x")).toThrow('Invalid color input: "bogus"');
	});
});

describe("edge cases", () => {
	it("hex shorthand is case-insensitive", () => {
		expect(always(fg("#FFF"))("x")).toBe("\u001b[38;2;255;255;255mx\u001b[39m");
		expect(always(fg("#aBc"))("x")).toBe("\u001b[38;2;170;187;204mx\u001b[39m");
	});

	it("boundary RGB values (0 and 255) round-trip", () => {
		expect(always(fg([0, 0, 0]))("x")).toBe("\u001b[38;2;0;0;0mx\u001b[39m");
		expect(always(fg([255, 255, 255]))("x")).toBe("\u001b[38;2;255;255;255mx\u001b[39m");
	});

	it("rejects out-of-range rgb() channels", () => {
		expect(() => always(fg("rgb(300, 0, 0)"))("x")).toThrow(TypeError);
		expect(() => always(fg("rgb(0 0 256)"))("x")).toThrow(TypeError);
	});

	it("rejects 4-digit hex", () => {
		expect(() => always(fg("#f00a"))("x")).toThrow(TypeError);
	});
});

describe("fg — depth fallback", () => {
	it('depth="256" grayscale stays in range and near-grays use the ramp', () => {
		// Light grays must not round past the palette (index ≤ 255).
		expect(ansi256(fg([244, 244, 244]))("x")).toBe("\u001b[38;5;255mx\u001b[39m");
		// Near-gray picks the closer grayscale entry over a distant cube entry.
		expect(ansi256(fg([120, 121, 122]))("x")).toBe("\u001b[38;5;243mx\u001b[39m");
	});

	it('depth="16" covers the standard 16-color palette mapping', () => {
		const cases: ReadonlyArray<{
			input: string;
			param: number;
		}> = [
			{ input: "#000000", param: 30 }, // black
			{ input: "#800000", param: 31 }, // dark red
			{ input: "#008000", param: 32 }, // dark green
			{ input: "#808000", param: 33 }, // dark yellow
			{ input: "#000080", param: 34 }, // dark blue
			{ input: "#800080", param: 35 }, // dark magenta
			{ input: "#008080", param: 36 }, // dark cyan
			{ input: "#c0c0c0", param: 97 }, // bright white (max channel ≥ 75% → bright bucket)
			{ input: "#ff0000", param: 91 }, // bright red
			{ input: "#00ff00", param: 92 }, // bright green
			{ input: "#ffff00", param: 93 }, // bright yellow
			{ input: "#0000ff", param: 94 }, // bright blue
			{ input: "#ff00ff", param: 95 }, // bright magenta
			{ input: "#00ffff", param: 96 }, // bright cyan
			{ input: "#ffffff", param: 97 }, // bright white
		];
		for (const { input, param } of cases) {
			expect(ansi16(fg(input))("x")).toBe(`\u001b[${param}mx\u001b[39m`);
		}
	});

	it('depth="none" returns text unchanged', () => {
		expect(never(fg("#ff0000"))("hello")).toBe("hello");
		expect(never(fg([0, 128, 255]))("hello")).toBe("hello");
		expect(never(fg("rebeccapurple"))("hello")).toBe("hello");
	});

	it("empty text + invalid color still throws at every depth", () => {
		for (const paint of [always, ansi256, ansi16, never]) {
			expect(() => paint(fg("definitely-not-a-color"))("")).toThrow("Invalid color input");
		}
	});
});

describe("bg — depth fallback", () => {
	it('depth="256" emits ansi-256 background (38; → 48; swap)', () => {
		expect(ansi256(bg("#00ff88"))("hello")).toBe("\u001b[48;5;48mhello\u001b[49m");
	});
});
