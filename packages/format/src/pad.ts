// Native padding counts UTF-16 units, not terminal columns.

import { stringWidth } from "./string-width.ts";

/**
 * Pad a string on the left (right-align) to the given visible width.
 *
 * Uses {@link stringWidth} to measure the string, so ANSI escape sequences
 * are excluded from the width calculation. If the string is already at or
 * beyond the target width, it is returned unchanged.
 *
 * @param text - The string to pad (may contain ANSI escapes).
 * @param width - The target visible width.
 * @param fillChar - The character used for padding (default: space).
 * @returns The padded string.
 */
export function padStart(text: string, width: number, fillChar = " "): string {
	const currentWidth = stringWidth(text);
	if (currentWidth >= width) {
		return text;
	}
	const padding = fillChar.repeat(width - currentWidth);
	return padding + text;
}

/**
 * Pad a string on the right (left-align) to the given visible width.
 *
 * Uses {@link stringWidth} to measure the string, so ANSI escape sequences
 * are excluded from the width calculation. If the string is already at or
 * beyond the target width, it is returned unchanged.
 *
 * @param text - The string to pad (may contain ANSI escapes).
 * @param width - The target visible width.
 * @param fillChar - The character used for padding (default: space).
 * @returns The padded string.
 */
export function padEnd(text: string, width: number, fillChar = " "): string {
	const currentWidth = stringWidth(text);
	if (currentWidth >= width) {
		return text;
	}
	const padding = fillChar.repeat(width - currentWidth);
	return text + padding;
}

/**
 * Center a string within the given visible width.
 *
 * Distributes padding evenly on both sides. When the remaining space is
 * odd, the extra character is placed on the right side.
 *
 * Uses {@link stringWidth} to measure the string, so ANSI escape sequences
 * are excluded from the width calculation. If the string is already at or
 * beyond the target width, it is returned unchanged.
 *
 * @param text - The string to center (may contain ANSI escapes).
 * @param width - The target visible width.
 * @param fillChar - The character used for padding (default: space).
 * @returns The centered string.
 */
export function center(text: string, width: number, fillChar = " "): string {
	const currentWidth = stringWidth(text);
	if (currentWidth >= width) {
		return text;
	}
	const totalPadding = width - currentWidth;
	const leftPadding = Math.floor(totalPadding / 2);
	const rightPadding = totalPadding - leftPadding;
	return fillChar.repeat(leftPadding) + text + fillChar.repeat(rightPadding);
}
