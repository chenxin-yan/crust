import { isTerminal } from "@crustjs/utils/terminal";

import type { CapabilityOverrides, ColorDepth, StyleOptions } from "./types.ts";

function read<Key extends keyof CapabilityOverrides>(
	overrides: CapabilityOverrides | undefined,
	key: Key,
	environment: CapabilityOverrides[Key],
): CapabilityOverrides[Key] {
	return overrides !== undefined && key in overrides ? overrides[key] : environment;
}

let stdoutIsTerminal: boolean | undefined;

// Never touches `process.stdout`, which takes Bun about 5 ms to create. Descriptor 1 is asked
// once: that takes system calls, and every unbound style lands here on each call.
function readTTY(options: StyleOptions | undefined): boolean {
	const output = options?.output;
	return output ? output.isTTY === true : (stdoutIsTerminal ??= isTerminal(1));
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

interface AnsiSettings {
	readonly modifiers: boolean;
	readonly forceColor: string | undefined;
	readonly term: string | undefined;
}

export interface Capabilities extends AnsiSettings {
	readonly colors: boolean;
	readonly colorTerm: string | undefined;
}

/** Modifiers and links follow FORCE_COLOR and the output, but ignore NO_COLOR. */
function ansiSettings(options?: StyleOptions): AnsiSettings {
	const overrides = options?.overrides;
	const forceColor =
		options?.mode === "always"
			? "3"
			: options?.mode === "never"
				? "0"
				: read(overrides, "forceColor", process.env.FORCE_COLOR);
	const term = read(overrides, "term", process.env.TERM);
	const modifiers =
		forceColor === undefined
			? readTTY(options) && !isDumbTerm(term)
			: !forceColorDisables(forceColor);
	return { modifiers, forceColor, term };
}

export function resolveModifierCapability(options?: StyleOptions): boolean {
	return ansiSettings(options).modifiers;
}

export function resolveColorCapability(
	{ modifiers, forceColor }: AnsiSettings = ansiSettings(),
	overrides?: CapabilityOverrides,
): boolean {
	return (
		modifiers && (forceColor !== undefined || !read(overrides, "noColor", process.env.NO_COLOR))
	);
}

// Capture the depth inputs here, but leave depth detection to fg/bg so named styles drop it.
export function resolveCapabilities(options?: StyleOptions): Capabilities {
	const settings = ansiSettings(options);
	return {
		...settings,
		colors: resolveColorCapability(settings, options?.overrides),
		colorTerm: read(options?.overrides, "colorTerm", process.env.COLORTERM),
	};
}

export function resolveColorDepth(
	{ colors, forceColor, colorTerm, term }: Capabilities = resolveCapabilities(),
): ColorDepth {
	if (!colors) {
		return "none";
	}
	if (forceColor === "1") {
		return "16";
	}
	if (forceColor === "2") {
		return "256";
	}
	if (forceColor === "3") {
		return "truecolor";
	}
	return detectDepth(colorTerm, term);
}
