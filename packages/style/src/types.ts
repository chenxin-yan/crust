import type { NamedColor } from "./named-color-values.ts";

/** Completion hints for supported non-named color strings. */
type ColorSyntaxHint = "#" | "rgb()";

/**
 * String forms accepted by `fg` / `bg`.
 *
 * Editors autocomplete the 148 CSS {@link NamedColor | named colors}
 * plus {@link ColorSyntaxHint | syntax hints} for hex (`#`) and `rgb()`.
 * Other strings remain assignable so dynamic input can be validated at runtime.
 */
export type ColorString = NamedColor | ColorSyntaxHint | (string & {});

/**
 * Input accepted by `fg` and `bg`.
 *
 * Accepted shapes are hex strings (`#rgb` / `#rrggbb`), the 148 named CSS
 * colors, `rgb(r, g, b)` / `rgb(r g b)` strings, and `[r, g, b]` tuples with
 * integer channels from 0 through 255 (separators must not be mixed).
 * Invalid inputs throw `TypeError` at call time.
 */
export type ColorInput = ColorString | readonly [r: number, g: number, b: number];

/**
 * Color emission mode for configured styles.
 *
 * - `"auto"` — Read the environment on resolution: colors are emitted
 *   when the selected output (file descriptor 1 when omitted) is a TTY, `TERM` is not `dumb`, and
 *   `NO_COLOR` is not set (or is empty); non-color modifiers (bold, italic, etc.) follow
 *   TTY and `TERM=dumb` only and are **not** affected by `NO_COLOR`. `FORCE_COLOR`, when set, decides
 *   unconditionally for both (the all-ANSI switch).
 * - `"always"` — Always emit ANSI codes regardless of terminal detection.
 * - `"never"` — Suppress every form of ANSI (colors, modifiers,
 *   hyperlinks); functions return plain text.
 *
 * Named styles, dynamic colors, links and `pipe` use live `"auto"` settings.
 */
export type ColorMode = "auto" | "always" | "never";

/**
 * Resolved color depth tier for a terminal.
 *
 * - `"truecolor"` — 24-bit color. Required for full {@link ColorInput} fidelity.
 * - `"256"` — 256-color extended palette; arbitrary RGB inputs are quantized.
 * - `"16"` — Standard 16-color ANSI (`\x1b[3X/9Xm` fg, `\x1b[4X/10Xm` bg).
 *   Quantized in-package to the closest match against the basic ANSI
 *   color set.
 * - `"none"` — Color emission is disabled. {@link fg} / {@link bg} return the
 *   input text unchanged.
 */
export type ColorDepth = "truecolor" | "256" | "16" | "none";

/**
 * Environment inputs that replace `process.env` reads field by field.
 *
 * Each key present replaces its `process.env` read; omitted keys still read the real
 * value. Use it to simulate terminal environments in tests.
 */
export interface CapabilityOverrides {
	/** Override `process.env.NO_COLOR`. Non-empty values disable color. */
	readonly noColor?: string | undefined;
	/**
	 * Override `process.env.FORCE_COLOR`. When set, decides unconditionally
	 * (overrides TTY and `NO_COLOR`): `"0"` / `"false"` force all ANSI off;
	 * `"1"` / `"2"` / `"3"` force color on at 16 / 256 / truecolor depth;
	 * any other value forces on at the detected depth.
	 */
	readonly forceColor?: string | undefined;
	/** Override `process.env.COLORTERM`. */
	readonly colorTerm?: string | undefined;
	/** Override `process.env.TERM`. */
	readonly term?: string | undefined;
}

/**
 * Settings resolved once by `createStyle`.
 */
export interface StyleOptions {
	/**
	 * Color emission mode.
	 * @default "auto"
	 */
	readonly mode?: ColorMode | undefined;
	/**
	 * The stream the styled text is written to, such as `process.stderr` or an invocation's
	 * `stderr`: in `"auto"` mode it decides instead of file descriptor 1, and is a terminal only
	 * when its `isTTY` is `true` (a Node.js stream that is no terminal reports `undefined`).
	 */
	readonly output?:
		| { readonly isTTY?: boolean | undefined; write?(text: string): void }
		| undefined;
	/** Per-field environment inputs: each key present replaces its `process.env` read, and omitted keys still read the real value. */
	readonly overrides?: CapabilityOverrides | undefined;
}

/** Input accepted by style functions. Nullish values become an empty string; others are stringified. */
export type StyleInput = { toString(): string } | null | undefined;

/** A text transform accepted by composers and theme slots. */
export type StyleFn = (text: string) => string;

/** A callable style, also usable as a tagged template or a {@link StyleFn}. */
export interface PlainStyleFn {
	/**
	 * Apply the style to a string. `null` / `undefined` return `""`;
	 * other non-string inputs are stringified via `String(value)`.
	 */
	(text: StyleInput): string;
	/**
	 * Apply the style to a tagged template literal. Interpolated values
	 * are coerced via `String(...)`; nested style calls inside `${...}`
	 * work because each inner style emits its own ANSI sequences,
	 * and the outer style is re-opened after any inner close code that
	 * matches the outer close.
	 */
	(strings: TemplateStringsArray, ...values: Array<unknown>): string;
}
