import { expect, it } from "vite-plus/test";

import { center, padEnd, padStart } from "../src/pad.ts";

it.each([
	["padStart", padStart],
	["padEnd", padEnd],
	["center", center],
])("%s leaves text at or beyond the target width unchanged", (_name, pad) => {
	expect(pad("hello", 5)).toBe("hello");
	expect(pad("hello", 4)).toBe("hello");
});

it("padStart pads with a custom fill character", () => {
	expect(padStart("hi", 5, ".")).toBe("...hi");
});

it("center puts the extra character on the right for odd padding", () => {
	expect(center("hi", 7)).toBe("  hi   ");
});

it.each([
	["padStart", padStart, 5, "   ", ""],
	["padEnd", padEnd, 5, "", "   "],
	["center", center, 6, "  ", "  "],
])("%s pads based on visible width, ignoring ANSI", (_name, pad, width, before, after) => {
	const styled = "\u001b[1mhi\u001b[22m";
	expect(pad(styled, width)).toBe(`${before}${styled}${after}`);
});
