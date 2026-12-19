import { bold, createStyle, cyan, dim, green, red } from "@crustjs/style";
import type { StyleFn } from "@crustjs/style";

import type { PromptTheme } from "./types.ts";

function themeFromStyle(paint: (style: StyleFn) => StyleFn): PromptTheme {
	const accent = paint(cyan);
	const muted = paint(dim);
	return {
		prefix: accent,
		message: paint(bold),
		placeholder: muted,
		cursor: accent,
		selected: accent,
		unselected: muted,
		error: paint(red),
		success: paint(green),
		hint: muted,
		filterMatch: accent,
	};
}

/**
 * Uses `@crustjs/style` color functions for ANSI output that respects
 * terminal capability detection (NO_COLOR, non-TTY graceful degradation).
 * Its TTY check reads `process.stdout`; prompts fill unset theme slots
 * with these styles detected from their own output stream instead.
 */
export const defaultTheme: PromptTheme = /* @__PURE__ */ themeFromStyle((style) => style);

/** {@link defaultTheme} with color support detected from `output` rather than stdout. */
export function defaultThemeFor(output: { readonly isTTY?: boolean | undefined }): PromptTheme {
	// Detect capabilities once per prompt, not on every redraw.
	return themeFromStyle(createStyle({ output }));
}
