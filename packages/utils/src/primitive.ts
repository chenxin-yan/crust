/** Supported primitive type literals shared by Crust packages. */
export type BaseValueType = "string" | "number" | "boolean";

/**
 * Resolves a primitive type literal to its corresponding TypeScript type.
 *
 * @example
 * ```ts
 * type Port = ResolvePrimitive<"number">;
 * //   ^? number
 * ```
 */
export type ResolvePrimitive<T extends BaseValueType> = T extends "string"
	? string
	: T extends "number"
		? number
		: T extends "boolean"
			? boolean
			: never;

/**
 * Attempts to coerce a string to a number, returning `undefined` when the
 * result is `NaN` or the input is blank. Callers decide whether `undefined`
 * means throw or fallback.
 *
 * @example
 * ```ts
 * tryCoerceNumber("42"); // 42
 * tryCoerceNumber("abc"); // undefined
 * tryCoerceNumber(""); // undefined
 * ```
 */
export function tryCoerceNumber(raw: string): number | undefined {
	// `Number("")` and `Number("  ")` are 0, which would turn `PORT=` into port 0.
	if (raw.trim() === "") {
		return undefined;
	}
	const num = Number(raw);
	return Number.isNaN(num) ? undefined : num;
}

const BOOLEAN_WORDS: Readonly<Record<string, boolean>> = Object.assign(
	Object.create(null) as Record<string, boolean>,
	{
		true: true,
		"1": true,
		yes: true,
		on: true,
		false: false,
		"0": false,
		no: false,
		off: false,
	},
);

/**
 * Reads boolean text: `true`, `1`, `yes`, `on` or `false`, `0`, `no`, `off`, in
 * any letter case. Returns `undefined` for any other text; callers decide
 * whether that means throw or fallback.
 *
 * @example
 * ```ts
 * tryCoerceBoolean("YES"); // true
 * tryCoerceBoolean("off"); // false
 * tryCoerceBoolean("maybe"); // undefined
 * ```
 */
export function tryCoerceBoolean(raw: string): boolean | undefined {
	return BOOLEAN_WORDS[raw.toLowerCase()];
}
