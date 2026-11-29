// ────────────────────────────────────────────────────────────────────────────
// ANSI Codes — Open/close escape sequences for modifiers and colors
// ────────────────────────────────────────────────────────────────────────────

/**
 * An ANSI style pair consisting of an opening and closing escape sequence.
 *
 * @example
 * ```ts
 * const bold: AnsiPair = { open: "\x1b[1m", close: "\x1b[22m" };
 * ```
 */
export interface AnsiPair {
	readonly open: string;
	readonly close: string;
}

// Style method → `[open, close]` SGR parameters. Literal tables keep the
// method-name union inferable under isolatedDeclarations.
const modifierCodes = {
	/** Bold / increased intensity. */
	bold: [1, 22],
	/** Dim / decreased intensity. */
	dim: [2, 22],
	italic: [3, 23],
	underline: [4, 24],
	/** Inverse / reverse video. */
	inverse: [7, 27],
	/** Hidden / conceal. */
	hidden: [8, 28],
	/** Strikethrough / crossed out. */
	strikethrough: [9, 29],
} as const;

const colorCodes = {
	black: [30, 39],
	red: [31, 39],
	green: [32, 39],
	yellow: [33, 39],
	blue: [34, 39],
	magenta: [35, 39],
	cyan: [36, 39],
	white: [37, 39],
	/** Bright black (gray). */
	gray: [90, 39],
	brightRed: [91, 39],
	brightGreen: [92, 39],
	brightYellow: [93, 39],
	brightBlue: [94, 39],
	brightMagenta: [95, 39],
	brightCyan: [96, 39],
	brightWhite: [97, 39],

	bgBlack: [40, 49],
	bgRed: [41, 49],
	bgGreen: [42, 49],
	bgYellow: [43, 49],
	bgBlue: [44, 49],
	bgMagenta: [45, 49],
	bgCyan: [46, 49],
	bgWhite: [47, 49],
	bgBrightBlack: [100, 49],
	bgBrightRed: [101, 49],
	bgBrightGreen: [102, 49],
	bgBrightYellow: [103, 49],
	bgBrightBlue: [104, 49],
	bgBrightMagenta: [105, 49],
	bgBrightCyan: [106, 49],
	bgBrightWhite: [107, 49],
} as const;

export type StyleMethodName = keyof typeof modifierCodes | keyof typeof colorCodes;

// Each derived table is a nested pure call so bundles that never chain drop it;
// bundlers keep a spread or an unannotated argument call.
const styleMethodCodes = /* @__PURE__ */ Object.assign({}, modifierCodes, colorCodes);

export const styleMethodNames: ReadonlyArray<StyleMethodName> = /* @__PURE__ */ Object.freeze(
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript types `Object.keys` as `string[]`; `styleMethodCodes` is the two literal code tables of this module, whose keys are StyleMethodName.
	/* @__PURE__ */ Object.keys(styleMethodCodes) as Array<StyleMethodName>,
);

/** An object with `valueOf(name)` under every style method name, in {@link styleMethodNames} order. */
export function styleMethodRecord<V>(
	valueOf: (name: StyleMethodName) => V,
): Record<StyleMethodName, V> {
	const record: Partial<Record<StyleMethodName, V>> = {};
	for (const name of styleMethodNames) {
		record[name] = valueOf(name);
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot follow that the loop over `styleMethodNames`, which lists every StyleMethodName, fills every key.
	return record as Record<StyleMethodName, V>;
}

export const styleMethodPairs: Readonly<Record<StyleMethodName, AnsiPair>> =
	/* @__PURE__ */ Object.freeze(
		/* @__PURE__ */ styleMethodRecord((name) => {
			const [open, close] = styleMethodCodes[name];
			return { open: `\u001b[${open}m`, close: `\u001b[${close}m` };
		}),
	);

export function isModifierName(name: StyleMethodName): boolean {
	return Object.hasOwn(modifierCodes, name);
}
