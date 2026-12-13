import { resolveColorDepth } from "./capability.ts";
import { namedColorValues } from "./named-color-values.ts";
import type { NamedColor } from "./named-color-values.ts";
import { applyStyle, styleFn } from "./style-engine.ts";
import type { AnsiPair } from "./style-engine.ts";
import type { ColorDepth, ColorInput, PlainStyleFn } from "./types.ts";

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
		if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(input)) {
			const hex = Number.parseInt(input.slice(1), 16);
			// Multiplying a single hex digit by 17 repeats it: 0xa → 0xaa.
			return input.length === 4
				? [(hex >> 8) * 17, ((hex >> 4) & 15) * 17, (hex & 15) * 17]
				: [hex >> 16, (hex >> 8) & 255, hex & 255];
		}

		const value = input.toLowerCase();
		if (isNamedColor(value)) {
			return namedColorValues[value];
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

function color(kind: "fg" | "bg", input: ColorInput): PlainStyleFn {
	const [r, g, b] = parseRgb(input);
	const foreground = kind === "fg";
	const close = foreground ? "\u001b[39m" : "\u001b[49m";
	let previous: ColorDepth | undefined;
	let pair: AnsiPair;
	return styleFn((text, fixed) => {
		const depth = resolveColorDepth(fixed);
		if (depth === "none") {
			return text;
		}
		// A stored style follows depth changes without quantizing the same RGB on each call.
		if (depth !== previous) {
			let code: string | number;
			if (depth === "16") {
				code = rgbToAnsi16Param(r, g, b) + (foreground ? 0 : 10);
			} else {
				const channels = depth === "256" ? `5;${rgbToAnsi256(r, g, b)}` : `2;${r};${g};${b}`;
				code = `${foreground ? 38 : 48};${channels}`;
			}
			pair = { open: `\u001b[${code}m`, close };
			previous = depth;
		}
		return applyStyle(text, pair);
	});
}

/** Create a foreground style, validating the color immediately. */
export function fg(input: ColorInput): PlainStyleFn {
	return color("fg", input);
}

/** Create a background style, validating the color immediately. */
export function bg(input: ColorInput): PlainStyleFn {
	return color("bg", input);
}
