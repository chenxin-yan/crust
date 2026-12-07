// ────────────────────────────────────────────────────────────────────────────
// Theme — Default theme and resolution for @crustjs/prompts
// ────────────────────────────────────────────────────────────────────────────

import { bold, createPlainStyle, cyan, dim, green, red } from "@crustjs/style";
import type { PlainStyle } from "@crustjs/style";

import type { PromptTheme } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Default Theme
// ────────────────────────────────────────────────────────────────────────────

function themeFromStyle(
	s: Pick<PlainStyle, "bold" | "cyan" | "dim" | "green" | "red">,
): PromptTheme {
	return {
		prefix: s.cyan,
		message: s.bold,
		placeholder: s.dim,
		cursor: s.cyan,
		selected: s.cyan,
		unselected: s.dim,
		error: s.red,
		success: s.green,
		hint: s.dim,
		filterMatch: s.cyan,
	};
}

/**
 * Default prompt theme with a polished, gum/clack-inspired aesthetic.
 *
 * Uses `@crustjs/style` color functions for ANSI output that respects
 * terminal capability detection (NO_COLOR, non-TTY graceful degradation).
 * Its TTY check reads `process.stdout`; prompts fill unset theme slots
 * with these styles detected from their own output stream instead.
 */
export const defaultTheme: PromptTheme = /* @__PURE__ */ themeFromStyle({
	bold,
	cyan,
	dim,
	green,
	red,
});

/** {@link defaultTheme} with color support detected from `output` rather than stdout. */
export function defaultThemeFor(output: { readonly isTTY?: boolean | undefined }): PromptTheme {
	// Same TTY state as the default theme's styles read (the stream, not descriptor 1, which in a
	// worker thread can be a terminal while the stream is not): they already decide, without a new style.
	// oxlint-disable-next-line crust-perf/no-process-is-tty -- the stream the default theme's styles read.
	if ((output.isTTY ?? false) === (process.stdout?.isTTY ?? false)) {
		return defaultTheme;
	}
	// Env is snapshotted once per prompt/spinner here; changing it mid-render is not a real use case.
	return themeFromStyle(createPlainStyle({ overrides: { isTTY: output.isTTY } }));
}
