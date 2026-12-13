import { bold, createStyle, green, magenta, red } from "@crustjs/style";
import type { StyleFn } from "@crustjs/style";

export interface ProgressTheme {
	/** Spinner frame characters while the task is running. */
	readonly spinner: StyleFn;
	/** The status message displayed beside the spinner or final symbol. */
	readonly message: StyleFn;
	/** Final success symbol styling. */
	readonly success: StyleFn;
	/** Final error symbol styling. */
	readonly error: StyleFn;
}

/** Partial version of `ProgressTheme` for user overrides. */
export type PartialProgressTheme = Partial<ProgressTheme>;

function themeFromStyle(paint: (style: StyleFn) => StyleFn): ProgressTheme {
	return {
		spinner: paint(magenta),
		message: paint(bold),
		success: paint(green),
		error: paint(red),
	};
}

/**
 * Default theme; its TTY check reads `process.stdout`. Spinners fill unset
 * theme slots with these styles detected from their own output instead.
 */
export const defaultTheme: ProgressTheme = /* @__PURE__ */ themeFromStyle((style) => style);

/**
 * {@link defaultTheme} with color support detected from `output` rather than stdout, so a spinner
 * never creates `process.stdout` just to pick its colors.
 */
export function defaultThemeFor(output: { readonly isTTY?: boolean | undefined }): ProgressTheme {
	// Env is snapshotted once per spinner here; changing it mid-render is not a real use case.
	return themeFromStyle(createStyle({ output }));
}
