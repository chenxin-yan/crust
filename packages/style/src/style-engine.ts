// ────────────────────────────────────────────────────────────────────────────
// Style Engine — Nesting-safe ANSI style application
// ────────────────────────────────────────────────────────────────────────────

import type { AnsiPair } from "./ansi-codes.ts";
import type { PlainStyleFn, StyleInput } from "./types.ts";

/**
 * Apply an ANSI style pair to a string with nesting-safe composition.
 *
 * When the input already contains the close sequence for the applied style
 * (e.g. from a nested style call that shares the same close code), the engine
 * reopens the outer style after each inner close to prevent style bleed.
 *
 * @param text - The string to style.
 * @param style - The ANSI pair to apply.
 * @returns The styled string, or the original string if empty.
 *
 * @example
 * ```ts
 * import { applyStyle } from "./style-engine.ts";
 * import { styleMethodPairs } from "./ansi-codes.ts";
 *
 * // Simple usage
 * applyStyle("hello", styleMethodPairs.bold); // "\x1b[1mhello\x1b[22m"
 *
 * // Nesting: bold wraps a red segment — bold reopens after red's close
 * const inner = applyStyle("world", styleMethodPairs.red);
 * applyStyle(`hello ${inner}!`, styleMethodPairs.bold);
 * ```
 */
export function applyStyle(text: StyleInput, style: AnsiPair): string {
	// Defensive: coerce nullish/non-string inputs to "" so styled output is
	// safe to capture in logs and pipe into files. JS callers ignoring our
	// types still get correct behavior — no crashes, no `"undefined"` ANSI
	// blobs (chalk's behavior). See `ansis` parity table for prior art.
	if (text === null || text === undefined) {
		return "";
	}
	let result = String(text);
	if (result === "") {
		return "";
	}

	const { open, close } = style;

	// If the text already contains our close sequence, reopen the style after
	// each occurrence to keep the outer style active. This handles both:
	// 1. Nested styles that share the same close code (e.g. bold + dim both
	//    close with \x1b[22m).
	// 2. Text that was pre-styled and already contains matching close codes.
	if (result.includes(close)) {
		result = result.replaceAll(close, close + open);
	}

	return open + result + close;
}

function isTemplateStringsArray(
	value: StyleInput | TemplateStringsArray,
): value is TemplateStringsArray {
	return Array.isArray(value) && "raw" in value && Array.isArray(value.raw);
}

/**
 * Resolve the text of a style function call: a direct `fn(text)` call passes
 * `text` through; a tagged template `` fn`a ${b}` `` joins its cooked strings
 * with each value coerced via `String(...)`.
 */
export function callText(
	first: StyleInput | TemplateStringsArray,
	values: ReadonlyArray<unknown>,
): StyleInput {
	if (!isTemplateStringsArray(first)) {
		return first;
	}
	let text = "";
	for (let i = 0; i < first.length; i++) {
		text += first[i] ?? "";
		if (i < values.length) {
			text += String(values[i]);
		}
	}
	return text;
}

/** A plain (non-chaining) style function that applies `pair` while `enabled()` is true. */
export function plainStyleFn(pair: AnsiPair, enabled: () => boolean): PlainStyleFn {
	return (first: StyleInput | TemplateStringsArray, ...values: Array<unknown>) => {
		const text = callText(first, values);
		return enabled()
			? applyStyle(text, pair)
			: text === null || text === undefined
				? ""
				: String(text);
	};
}
