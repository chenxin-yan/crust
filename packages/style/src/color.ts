// ────────────────────────────────────────────────────────────────────────────
// Dynamic Colors — portable depth-aware `fg` / `bg` helpers.
// ────────────────────────────────────────────────────────────────────────────
// Inputs are intentionally limited to hex, `rgb()` strings, rgb triples, and
// named colors.

import type { AnsiPair } from "./ansi-codes.ts";
import { namedColorValues } from "./named-color-values.ts";
import type { NamedColor } from "./named-color-values.ts";
import { applyStyle } from "./style-engine.ts";
import type { ColorDepth, ColorInput } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────────────────────────

/** Foreground close: matches the close of every static fg color (`\x1b[39m`). */
const FG_CLOSE = "\u001b[39m";

/** Background close: matches the close of every static bg color (`\x1b[49m`). */
const BG_CLOSE = "\u001b[49m";

/** Foreground/background extended-color SGR introducers. */
const FG_INTRODUCER = "\u001b[38;";
const BG_INTRODUCER = "\u001b[48;";

// ────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────────────────────

/** Quote supported inputs, falling back to `String()` for hostile runtime values. */
function describeInput(input: ColorInput): string {
	try {
		return JSON.stringify(input) ?? String(input);
	} catch {
		return String(input);
	}
}

function isNamedColor(value: string): value is NamedColor {
	return Object.hasOwn(namedColorValues, value);
}

/** Parse a supported color into an RGB triple. */
function parseRgb(input: ColorInput): readonly [number, number, number] {
	if (Array.isArray(input)) {
		if (
			input.length === 3 &&
			input.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)
		) {
			return [input[0], input[1], input[2]];
		}
	} else if (typeof input === "string") {
		const value = input.toLowerCase();
		if (isNamedColor(value)) {
			return namedColorValues[value];
		}

		const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
		if (hex) {
			const expanded =
				hex.length === 3
					? hex
							.split("")
							.map((digit) => digit + digit)
							.join("")
					: hex;
			return [
				Number.parseInt(expanded.slice(0, 2), 16),
				Number.parseInt(expanded.slice(2, 4), 16),
				Number.parseInt(expanded.slice(4, 6), 16),
			];
		}

		// Comma form and space form are matched separately so mixed separators
		// like `rgb(1, 2 3)` stay invalid.
		const rgb =
			/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value) ??
			/^rgb\(\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*\)$/.exec(value);
		if (rgb) {
			const channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] as const;
			if (channels.every((channel) => channel <= 255)) {
				return channels;
			}
		}
	}
	throw new TypeError(`Invalid color input: ${describeInput(input)}`);
}

function rgbToAnsi256(r: number, g: number, b: number): number {
	const levels = [0, 95, 135, 175, 215, 255] as const;
	const nearest = (channel: number) =>
		levels.reduce<{ index: number; value: number }>(
			(best, value, index) =>
				Math.abs(value - channel) < Math.abs(best.value - channel) ? { index, value } : best,
			{ index: 0, value: levels[0] },
		);
	const [cubeR, cubeG, cubeB] = [nearest(r), nearest(g), nearest(b)];
	// Grayscale ramp candidate: indexes 232–255 cover 8–238 in steps of 10.
	// Clamping keeps light grays in range; comparing against the cube keeps
	// near-grays like [120, 121, 122] on the ramp instead of a distant cube entry.
	const grayIndex = Math.min(23, Math.max(0, Math.round(((r + g + b) / 3 - 8) / 10)));
	const gray = 8 + grayIndex * 10;
	const distance = (cr: number, cg: number, cb: number) =>
		(r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
	return distance(gray, gray, gray) < distance(cubeR.value, cubeG.value, cubeB.value)
		? 232 + grayIndex
		: 16 + 36 * cubeR.index + 6 * cubeG.index + cubeB.index;
}

/**
 * Quantize `[r, g, b]` to a foreground SGR parameter (`30`–`37`, `90`–`97`).
 * Same algorithm as `ansi-styles` / `chalk`: bucket each channel at 50%,
 * pack into a 3-bit base color, then add 60 for bright when the max
 * channel rounds up. Call sites add `+10` for backgrounds.
 */
function rgbToAnsi16Param(r: number, g: number, b: number): number {
	const maxChannel = Math.max(r, g, b);
	const brightnessBucket = Math.round(maxChannel / 127.5); // 0 → black, 1 → normal, 2 → bright
	if (brightnessBucket === 0) {
		return 30; // black
	}
	let ansi =
		30 + (((Math.round(b / 255) << 2) | (Math.round(g / 255) << 1) | Math.round(r / 255)) & 0b111);
	if (brightnessBucket === 2) {
		ansi += 60;
	}
	return ansi;
}

/**
 * Foreground SGR open sequence at `depth`.
 */
function fgOpen(input: ColorInput, depth: Exclude<ColorDepth, "none">): string {
	const [r, g, b] = parseRgb(input);
	if (depth === "16") {
		return `\u001b[${rgbToAnsi16Param(r, g, b)}m`;
	}
	if (depth === "256") {
		return `\u001b[38;5;${rgbToAnsi256(r, g, b)}m`;
	}
	return `\u001b[38;2;${r};${g};${b}m`;
}

/**
 * Background SGR open sequence at `depth`. For `truecolor` / `256`,
 * derived from {@link fgOpen} by swapping the `\x1b[38;` introducer for
 * `\x1b[48;` (both the truecolor and 256-color forms use it). For `16`,
 * quantized directly to a real background SGR.
 */
function bgOpen(input: ColorInput, depth: Exclude<ColorDepth, "none">): string {
	if (depth === "16") {
		const [r, g, b] = parseRgb(input);
		return `\u001b[${rgbToAnsi16Param(r, g, b) + 10}m`;
	}
	return fgOpen(input, depth).replace(FG_INTRODUCER, BG_INTRODUCER);
}

// ────────────────────────────────────────────────────────────────────────────
// AnsiPair factories (internal — back the chainable `.fg()` / `.bg()`)
// ────────────────────────────────────────────────────────────────────────────

export function colorPair(kind: "fg" | "bg", input: ColorInput, depth: ColorDepth): AnsiPair {
	if (depth === "none") {
		parseRgb(input); // validate, do not emit
		return { open: "", close: "" };
	}
	return {
		open: kind === "fg" ? fgOpen(input, depth) : bgOpen(input, depth),
		close: kind === "fg" ? FG_CLOSE : BG_CLOSE,
	};
}

// ────────────────────────────────────────────────────────────────────────────
// Direct styling functions
// ────────────────────────────────────────────────────────────────────────────

export function paint(
	kind: "fg" | "bg",
	text: string,
	input: ColorInput,
	depth: ColorDepth,
): string {
	// Validate the color before the empty-string short-circuit so bad inputs
	// fail consistently even when styling is disabled or text is empty.
	const pair = colorPair(kind, input, depth);
	return depth === "none" ? text : applyStyle(text, pair);
}
