// ────────────────────────────────────────────────────────────────────────────
// Capability — Terminal color support detection
// ────────────────────────────────────────────────────────────────────────────

import type { CapabilityOverrides, ColorDepth, StyleOptions } from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────────────────────

function read<Key extends keyof CapabilityOverrides>(
	overrides: CapabilityOverrides | undefined,
	key: Key,
	environment: CapabilityOverrides[Key],
): CapabilityOverrides[Key] {
	return overrides !== undefined && key in overrides ? overrides[key] : environment;
}

// A given output answers without touching `process.stdout`, which creating costs startup time.
function readTTY(options: StyleOptions | undefined): boolean {
	const output = options?.output;
	// oxlint-disable-next-line crust/no-process-is-tty -- the read `output` replaces; style depends on no package.
	return (output ? output.isTTY : process.stdout?.isTTY) === true;
}

function readForceColor(overrides: CapabilityOverrides | undefined): string | undefined {
	return read(overrides, "forceColor", process.env.FORCE_COLOR);
}

/** `FORCE_COLOR=0` / `FORCE_COLOR=false` mean "force off"; any other value forces on. */
function forceColorDisables(forceColor: string): boolean {
	return forceColor === "0" || forceColor === "false";
}

// terminfo's `dumb` terminal has no color or attribute capabilities; Node's `getColorDepth` and
// supports-color also let it override `COLORTERM`. Case-insensitive like the other `TERM` checks.
function isDumbTerm(term: string | undefined): boolean {
	return term?.toLowerCase() === "dumb";
}

function isTrueColorTerm(term: string): boolean {
	const lower = term.toLowerCase();
	return lower.includes("24bit") || lower.includes("truecolor") || lower.endsWith("-direct");
}

// Single source of truth for truecolor detection: covers both the
// `COLORTERM` exact-match heuristic and the `TERM` substring heuristic.
function detectsTruecolor(colorTerm: string | undefined, term: string | undefined): boolean {
	if (colorTerm !== undefined) {
		const lower = colorTerm.toLowerCase();
		if (lower === "truecolor" || lower === "24bit") {
			return true;
		}
	}
	return term !== undefined && isTrueColorTerm(term);
}

// Depth ladder shared by the forced and auto paths. Assumes color emission
// is already decided to be on — never returns "none".
function detectDepth(
	colorTerm: string | undefined,
	term: string | undefined,
): Exclude<ColorDepth, "none"> {
	if (detectsTruecolor(colorTerm, term)) {
		return "truecolor";
	}
	if (term?.toLowerCase().includes("256color")) {
		return "256";
	}
	return "16";
}

// ────────────────────────────────────────────────────────────────────────────
// Public API
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the color depth a terminal can emit.
 *
 * Resolution rules:
 * - `"never"` → `"none"`.
 * - `"always"` → `"truecolor"`.
 * - `"auto"`:
 *   1. `FORCE_COLOR` set → decides unconditionally (overrides TTY,
 *      `NO_COLOR`, and `TERM=dumb`, as in Node's `tty` color detection):
 *      `0` / `false` → `"none"`; `1` →
 *      `"16"`; `2` → `"256"`; `3` → `"truecolor"`; any other value
 *      (including empty) → forced on at the `COLORTERM` / `TERM`
 *      detected depth.
 *   2. Not a TTY OR `NO_COLOR` set non-empty OR `TERM=dumb`
 *      (case-insensitive) → `"none"`.
 *   3. `COLORTERM` is `"truecolor"` or `"24bit"` (case-insensitive) →
 *      `"truecolor"`.
 *   4. `TERM` ends with `-direct` OR contains `truecolor` / `24bit` →
 *      `"truecolor"`.
 *   5. `TERM` contains `256color` → `"256"`.
 *   6. Any other TTY value → `"16"`.
 *
 * Detection follows the ecosystem `FORCE_COLOR` / `NO_COLOR` / `COLORTERM`
 * / `TERM` conventions; no bespoke environment variables are introduced.
 *
 * @param options - The mode, the stream written to, and fixed environment values.
 * @returns The resolved {@link ColorDepth} tier.
 *
 * @example
 * ```ts
 * resolveColorDepth({ mode: "always" }); // "truecolor"
 * resolveColorDepth({ mode: "never" }); // "none"
 * resolveColorDepth({
 *   output: { isTTY: true },
 *   overrides: { noColor: undefined, colorTerm: "truecolor" },
 * }); // "truecolor"
 * resolveColorDepth({
 *   output: { isTTY: true },
 *   overrides: { noColor: undefined, colorTerm: undefined, term: "xterm-256color" },
 * }); // "256"
 * ```
 */
export function resolveColorDepth(options?: StyleOptions): ColorDepth {
	if (!resolveColorCapability(options)) {
		return "none";
	}
	const mode = options?.mode ?? "auto";
	const overrides = options?.overrides;

	if (mode === "always") {
		return "truecolor";
	}

	// auto mode
	const forceColor = readForceColor(overrides);
	if (forceColor === "1") {
		return "16";
	}
	if (forceColor === "2") {
		return "256";
	}
	if (forceColor === "3") {
		return "truecolor";
	}
	return detectDepth(
		read(overrides, "colorTerm", process.env.COLORTERM),
		read(overrides, "term", process.env.TERM),
	);
}

/**
 * Resolve whether colors should be emitted: whether {@link resolveColorDepth} is not `"none"`.
 * Code that only turns colors on or off calls this, so a bundle of it leaves out depth detection.
 *
 * @internal Not part of the public surface of `@crustjs/style`.
 */
export function resolveColorCapability(options?: StyleOptions): boolean {
	const mode = options?.mode ?? "auto";
	const overrides = options?.overrides;
	if (mode !== "auto") {
		return mode === "always";
	}

	const forceColor = readForceColor(overrides);
	if (forceColor !== undefined) {
		return !forceColorDisables(forceColor);
	}

	if (!readTTY(options)) {
		return false;
	}

	const noColor = read(overrides, "noColor", process.env.NO_COLOR);
	if (noColor !== undefined && noColor !== "") {
		return false;
	}

	return !isDumbTerm(read(overrides, "term", process.env.TERM));
}

/**
 * Resolve whether non-color ANSI modifiers should be emitted.
 *
 * In `"auto"` mode, modifiers are enabled when the selected output (`process.stdout` when omitted) is a TTY and `TERM`
 * is not `dumb`, but are **not** affected by `NO_COLOR` (which only
 * controls color output).
 * `FORCE_COLOR`, when set, decides unconditionally — it is the all-ANSI
 * switch, while `NO_COLOR` is the colors-only switch.
 *
 * @internal Exported only for use by {@link createStyle}; not part of the
 * public surface of `@crustjs/style`.
 */
export function resolveModifierCapability(options?: StyleOptions): boolean {
	const mode = options?.mode ?? "auto";
	const overrides = options?.overrides;
	if (mode === "always") {
		return true;
	}

	if (mode === "never") {
		return false;
	}

	const forceColor = readForceColor(overrides);
	if (forceColor !== undefined) {
		return !forceColorDisables(forceColor);
	}

	return readTTY(options) && !isDumbTerm(read(overrides, "term", process.env.TERM));
}
