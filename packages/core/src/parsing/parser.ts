import { JsonValueError, parseJsonValue } from "@crustjs/utils/json";
import type { ValidationIssue } from "@crustjs/utils/schema";
import { isUrl } from "@crustjs/utils/url";

import type { ExtensionDefaults } from "../api/extension.ts";
import type { CommandNode } from "../command/node.ts";
import { CrustError } from "../errors.ts";
import type {
	ArgDef,
	ArgsDef,
	FlagDef,
	FlagsDef,
	InferFlagValue,
	ParseResult,
	ParsedArgValue,
	ParsedFlagValue,
	RawParsedArgs,
	RawParsedFlags,
	RunInputPayload,
	RunInputValue,
	ValueSource,
} from "../types.ts";
import type { LocalValueBrand, UnknownKeysBrand } from "../validation/shared.ts";
import { coerceJson, coercePath, coerceUrl } from "./coercers.ts";
import { runSchema } from "./schema.ts";
import { checkDelimiter, flagEntries, flagsMayDeclare, flagTakesValue } from "./spellings.ts";
import type { FlagSpelling } from "./spellings.ts";

/** Environment variables consulted by `FlagDef.env`; `parseArgs` defaults to `process.env`. */
export type FlagEnvironment = Readonly<Record<string, string | undefined>>;

// ────────────────────────────────────────────────────────────────────────────
// Internal types
// ────────────────────────────────────────────────────────────────────────────

/**
 * Values bound from argv tokens, tagged before definition/value correlation erases.
 * `invalid` is an environment value already rejected; coercion rethrows it so it defers like the rest.
 * `env` names the variable a string value came from, so its errors name it too.
 * `member` is an exclusive group's value: the member given and its own value.
 */
type ArgvFlagValue =
	| { readonly kind: "boolean"; value: boolean | Array<boolean> }
	| { readonly kind: "count"; value: number }
	| {
			readonly kind: "string";
			value: string | Array<string>;
			readonly env?: string;
			/** Text an Extension bound, which has no command-line spelling to correct. */
			readonly bound?: true;
	  }
	| {
			readonly kind: "member";
			readonly flag: string;
			readonly def: FlagDef;
			readonly value: ArgvFlagValue;
	  }
	| { readonly kind: "invalid"; readonly error: CrustError };

/** Records a value error, keyed by its definition's label, instead of throwing it; see {@link parseArgs}. */
type DeferValueError = (error: CrustError, label: string) => void;

/** {@link ParseResult} plus the flag order, what the invocation supplied, and argv's value errors. */
export interface ArgvParseResult<
	A extends ArgsDef = ArgsDef,
	F extends FlagsDef = FlagsDef,
> extends ParseResult<A, F> {
	/**
	 * Canonical names of flags given a value, in the order the user gave them: argv by first
	 * occurrence, then environment values by name; structured input in key order.
	 * Extension flag handlers rank by it, so the first one on the command line wins.
	 */
	flagOrder: ReadonlyArray<string>;
	/** Positional arguments supplied by argv or typed `run()` input; later bound input cannot skip one. */
	suppliedArgs?: ReadonlySet<string>;
	/** `ExtensionContext.sources`; {@link bindStructuredInput} keeps the values argv gave. */
	sources: {
		readonly args: Readonly<Record<string, ValueSource>>;
		readonly flags: Readonly<Record<string, ValueSource>>;
	};
	/** Argv/env value errors by definition label, in binding order; {@link validateParsed} throws the first. */
	valueErrors?: ReadonlyMap<string, CrustError>;
}

// ────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────────────────────

// A finite decimal as written: no hex, `Infinity`, padding, or empty text, which `Number()` all accept.
const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const INTEGER = /^-?\d+$/;

/** Boolean text of a positional or an environment variable, in the order its error lists it. */
const BOOLEAN_TEXT: ReadonlyMap<string, boolean> = /* @__PURE__ */ new Map([
	["true", true],
	["false", false],
	["1", true],
	["0", false],
	["yes", true],
	["no", false],
	["on", true],
	["off", false],
]);

/**
 * Check a number for a `number` or `integer` definition or snapshot: finite (for `integer`, an
 * integer a number holds exactly) and within `min` and `max`. Typed `run()` values arrive as numbers; argv
 * and environment text is read by {@link coerceValue} first.
 */
export function checkNumber(
	def: {
		readonly type?: string | undefined;
		readonly min?: number | undefined;
		readonly max?: number | undefined;
	},
	value: number,
	label: string,
): number {
	if (def.type !== "number" && def.type !== "integer") {
		return value;
	}
	const kind = def.type === "integer" ? "an integer" : "a number";
	if (def.type === "integer" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
		throw new CrustError(
			"PARSE",
			`Expected an integer from ${Number.MIN_SAFE_INTEGER} to ${Number.MAX_SAFE_INTEGER} for ${label}; larger ones lose precision.`,
		);
	}
	const valid = def.type === "integer" ? Number.isInteger(value) : Number.isFinite(value);
	if (!valid) {
		throw new CrustError("PARSE", `Expected ${kind} for ${label}.`);
	}
	const { min, max } = def;
	if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
		const range =
			min === undefined
				? `of at most ${max}`
				: max === undefined
					? `of at least ${min}`
					: `from ${min} to ${max}`;
		throw new CrustError("PARSE", `Expected ${kind} ${range} for ${label}.`);
	}
	return value;
}

/**
 * Coerce a string value to the definition's type.
 */
function coerceBoolean(value: string, label: string): boolean {
	const bool = BOOLEAN_TEXT.get(value.toLowerCase());
	if (bool === undefined) {
		throw new CrustError(
			"PARSE",
			`Expected a boolean (${[...BOOLEAN_TEXT.keys()].join(", ")}) for ${label}.`,
		);
	}
	return bool;
}

function coerceValue(value: string, def: ArgDef | FlagDef, label: string) {
	const { type } = def;
	if (type === "number" || type === "integer") {
		const valid = (type === "integer" ? INTEGER : DECIMAL).test(value);
		return checkNumber(def, valid ? Number(value) : Number.NaN, label);
	}
	if (type === "boolean") {
		// Positional booleans arrive as text; option booleans are already native values.
		return coerceBoolean(value, label);
	}
	if (type === "url") {
		return coerceUrl(value, label);
	}
	if (type === "path") {
		return coercePath(value, label);
	}
	if (type === "json") {
		return coerceJson(value, label);
	}
	return value;
}

/**
 * Validate a raw argv string against a flag/arg `choices` list. Throws
 * `CrustError("PARSE", …)` when the value is not in the allowed set; like
 * every Core value error, the message names the definition, never the value
 * (except the `-t=vue` hint in `coerceFlagValue`, for command-line values only).
 *
 * Runs *before* any `parse` transform so the user-facing comparison is on
 * the raw token, not the post-`parse` value.
 */
function validateChoice(raw: string, choices: ReadonlyArray<string>, label: string): void {
	if (!choices.includes(raw)) {
		throw new CrustError(
			"PARSE",
			`Invalid value for ${label}. Expected one of: ${choices.join(", ")}`,
		);
	}
}

/** Invoke a user `parse` function on a raw token, wrapping errors. */
function invokeParse<ParseOutput>(
	parse: (raw: string) => ParseOutput,
	raw: string,
	label: string,
	index?: number,
): ParseOutput {
	const location = index === undefined ? label : `${label} element [${index}]`;
	try {
		return parse(raw);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new CrustError("PARSE", `Failed to parse ${location}: ${reason}`).withCause(error);
	}
}

/**
 * The text a default stands for, as `parse` receives argv: a string as itself, a URL as its
 * href, another object as its JSON, and any other value through `String()`.
 */
function defaultText(value: unknown): string {
	if (typeof value === "string") {
		return value;
	}
	if (typeof value === "object" && value !== null) {
		return isUrl(value) ? value.href : JSON.stringify(value);
	}
	return String(value);
}

/**
 * Resolve a flag/arg default to its runtime value, mirroring the argv-side
 * coercion pipeline so omitted-flag behavior matches user-supplied behavior:
 *
 *   raw default → parse | coerce → result
 *
 * Without this, `{ type: "path", default: "./dist" }` returns the raw
 * relative string while `--out ./dist` returns an absolute path.
 *
 * `parse` is preferred when present (matches the escape-hatch contract),
 * whatever the definition's type, as argv tokens go through it; a default
 * that is not a string is handed to it as {@link defaultText}.
 * `type: "path"` defaults are coerced through `coercePath` because their
 * default field is a raw string (`PathArgDef`, `type: "path"` flags). `url`
 * and `json` defaults are already in their resolved form (`URL` / `unknown`)
 * per the variant interfaces, so they pass through unchanged.
 */
function resolveDefault(def: ArgDef | FlagDef, label: string) {
	const { type, default: defaultValue, parse } = def;
	if (defaultValue === undefined) {
		return undefined;
	}

	if (parse) {
		if (Array.isArray(defaultValue)) {
			return defaultValue.map((v, i) => invokeParse(parse, defaultText(v), label, i));
		}
		return invokeParse(parse, defaultText(defaultValue), label);
	}

	if (type === "path") {
		if (Array.isArray(defaultValue)) {
			return defaultValue.map((v) => coercePath(String(v), label));
		}
		return coercePath(String(defaultValue), label);
	}

	// Occurrence output is mutable; retained defaults must not be rewritten by an action.
	return "multiple" in def && def.multiple && Array.isArray(defaultValue)
		? [...(defaultValue as ReadonlyArray<unknown>)]
		: defaultValue;
}

/**
 * Coerce one raw text token for an argument or flag:
 *   raw token → choices validation → parse transform (if set) → built-in coercion.
 * Schema-backed definitions receive the raw token unchanged, except that a
 * json flag's token is parsed as JSON first.
 */
function coerceToken(
	def: ArgDef | FlagDef,
	raw: string,
	label: string,
	index?: number,
): ParsedArgValue {
	if (def.schema && def.type !== "json") {
		return raw;
	}
	if (def.choices) {
		validateChoice(raw, def.choices, label);
	}
	if (def.parse) {
		return invokeParse(def.parse, raw, label, index);
	}
	return coerceValue(raw, def, label);
}

/**
 * Run one definition's coercion. With `defer`, a `CrustError` is recorded and the
 * definition stays unset (not defaulted) so the invocation can still reach `preRun`.
 */
function coerceOrDefer<T>(
	coerce: () => T,
	defer: DeferValueError | undefined,
	label: string,
): T | undefined {
	if (!defer) {
		return coerce();
	}
	try {
		return coerce();
	} catch (error) {
		if (!(error instanceof CrustError)) {
			throw error;
		}
		defer(error, label);
		return undefined;
	}
}

/** Coerce a single flag's parsed value; multi-value flags coerce per element. */
function coerceFlagValue(name: string, def: FlagDef, parsed: ArgvFlagValue): ParsedFlagValue {
	if (parsed.kind === "invalid") {
		throw parsed.error;
	}
	if (parsed.kind === "boolean" || parsed.kind === "count") {
		return parsed.value;
	}
	if (parsed.kind === "member") {
		return memberValue(parsed.flag, parsed.def, parsed.value, coerceFlagValue);
	}
	const { env, bound } = parsed;
	const label = env === undefined ? `--${name}` : `--${name} (from $${env})`;
	const coerce = (value: string, index?: number) => {
		try {
			return coerceToken(def, value, label, index);
		} catch (error) {
			// `-t=vue` keeps the `=`, as POSIX tools do; say how to write what was likely meant.
			const meant = value.slice(1);
			if (
				env !== undefined ||
				bound ||
				!value.startsWith("=") ||
				!meant ||
				!(error instanceof CrustError)
			) {
				throw error;
			}
			const spelling = def.short === undefined ? `--${name}` : `-${def.short}`;
			// The error is this call's own, so amending its message touches nothing shared.
			error.message = `${error.message.replace(/\.?$/, ".")} Write ${spelling} ${meant} or --${name}=${meant}.`;
			throw error;
		}
	};
	return Array.isArray(parsed.value)
		? parsed.value.map((value, i) => coerce(value, i))
		: coerce(parsed.value);
}

/** An exclusive group's value from its member's: `{ flag, value }`, or `{ flag }` for a boolean. */
function memberValue<V>(
	flag: string,
	member: FlagDef,
	value: V,
	coerce: (name: string, def: FlagDef, value: V) => ParsedFlagValue,
): ParsedFlagValue {
	const coerced = coerce(flag, member, value);
	return member.type === "boolean" ? { flag } : { flag, value: coerced };
}

/** Split repeatable occurrences on the declared delimiter, dropping empty segments. */
function splitOccurrences(
	values: ReadonlyArray<string>,
	delimiter: string | undefined,
): Array<string> {
	if (delimiter === undefined) {
		return [...values];
	}
	return values.flatMap((value) => value.split(delimiter)).filter((value) => value !== "");
}

/**
 * Convert an environment value's or bound text into the shape argv tokens produce, so the
 * shared coercion path (`choices`, `parse`, type conversion, schemas) runs identically. Bound
 * text with no occurrences is an empty list, as `--tags ""` is. Booleans read the same words as
 * positional booleans.
 *
 * @param text - A repeatable flag's occurrences after its `delimiter` split them, a fresh array
 *   the value keeps; the one text of a flag that is not `multiple`
 * @param variable - The environment variable the text came from; none for bound text
 */
function textFlagValue(
	name: string,
	def: FlagDef,
	text: string | Array<string>,
	variable?: string,
): ArgvFlagValue {
	if (def.type !== "boolean") {
		return variable === undefined
			? { kind: "string", value: text, bound: true }
			: { kind: "string", value: text, env: variable };
	}
	const label = variable === undefined ? `--${name}` : `--${name} (from $${variable})`;
	try {
		return {
			kind: "boolean",
			value:
				typeof text === "string"
					? coerceBoolean(text, label)
					: text.map((occurrence) => coerceBoolean(occurrence, label)),
		};
	} catch (error) {
		if (!(error instanceof CrustError)) {
			throw error;
		}
		return { kind: "invalid", error };
	}
}

/**
 * A set environment variable's text as a flag value: a repeatable flag's `delimiter` splits it,
 * and text that splits into no occurrences leaves the flag unset.
 */
function envFlagValue(
	name: string,
	def: FlagDef,
	[variable, text]: [string, string],
): ArgvFlagValue | undefined {
	if (!def.multiple) {
		return textFlagValue(name, def, text, variable);
	}
	const occurrences = splitOccurrences([text], def.delimiter);
	return occurrences.length === 0 ? undefined : textFlagValue(name, def, occurrences, variable);
}

/**
 * The first of a flag's `env` variables that is set, and its text. An empty
 * variable counts as unset for a boolean, which has no empty value.
 */
function envVariable(def: FlagDef, env: FlagEnvironment): [string, string] | undefined {
	for (const variable of [def.env ?? []].flat()) {
		// hasOwn: a variable named `constructor` must not read Object.prototype.
		const raw = Object.hasOwn(env, variable) ? env[variable] : undefined;
		if (raw !== undefined && !(raw === "" && def.type === "boolean")) {
			return [variable, raw];
		}
	}
	return undefined;
}

/**
 * Select each flag's source: argv > `env` > `default`.
 *
 * Source selection looks at explicit argv presence *before* delimiter
 * splitting, so `--tags ""` stays an argv value (an empty list) instead of
 * letting a stale environment variable or the default override an explicit
 * request. Structured `run()` input never reaches this function as
 * `argvValues`; {@link parseStructured} passes only its omitted flags.
 */
function applyEnvAndDelimiter(
	flagsDef: FlagsDef,
	argvValues: Readonly<Record<string, ArgvFlagValue | undefined>>,
	env: FlagEnvironment,
) {
	if (!flagsMayDeclare(flagsDef, "env") && !flagsMayDeclare(flagsDef, "delimiter")) {
		return argvValues;
	}
	const values: Record<string, ArgvFlagValue | undefined> = {};
	for (const [name, def] of flagEntries(flagsDef)) {
		// hasOwn: a flag named `constructor` must not read Object.prototype as a supplied value.
		const argvValue = Object.hasOwn(argvValues, name) ? argvValues[name] : undefined;
		if (argvValue !== undefined) {
			if (
				def.delimiter !== undefined &&
				argvValue.kind === "string" &&
				Array.isArray(argvValue.value)
			) {
				// `--filter ""` asks for an empty list.
				values[name] = {
					kind: "string",
					value: splitOccurrences(argvValue.value, def.delimiter),
				};
			} else {
				values[name] = argvValue;
			}
			continue;
		}
		if (def.flags) {
			values[name] = envMemberValue(def.flags, env);
			continue;
		}
		const found = envVariable(def, env);
		if (found) {
			values[name] = envFlagValue(name, def, found);
		}
	}
	return values;
}

/**
 * An exclusive group's environment value: the one member whose variable is set. A boolean
 * member set to false is not given.
 */
function envMemberValue(
	members: Readonly<Record<string, FlagDef>>,
	env: FlagEnvironment,
): ArgvFlagValue | undefined {
	const given = Object.entries(members).flatMap(([flag, def]) => {
		const found = envVariable(def, env);
		const value = found && envFlagValue(flag, def, found);
		if (!value || (value.kind === "boolean" && value.value === false)) {
			return [];
		}
		return [{ flag, def, value, label: `"--${flag}" (from $${found[0]})` }];
	});
	// A malformed boolean may mean false, so it is its own error rather than a conflict.
	const invalid = given.find(({ value }) => value.kind === "invalid");
	const [first, second] = invalid ? [invalid] : given;
	if (first && second) {
		return { kind: "invalid", error: exclusiveConflict(first.label, second.label) };
	}
	return first && { kind: "member", flag: first.flag, def: first.def, value: first.value };
}

function exclusiveConflict(first: string, second: string): CrustError {
	return new CrustError("VALIDATION", `Flags ${first} and ${second} cannot be used together`);
}

/**
 * Resolve all flag definitions against the canonical parsed values.
 * Handles coercion and default values; unknown names are the caller's concern.
 */
function resolveFlags<F extends FlagsDef, V>(
	flagsDef: F,
	values: Readonly<Record<string, V | undefined>>,
	coerce: (name: string, def: FlagDef, value: V) => ParsedFlagValue,
	defer?: DeferValueError,
	present?: Set<string>,
): RawParsedFlags<F> {
	const resolved: Record<string, ParsedFlagValue> = {};
	for (const [name, def] of flagEntries(flagsDef)) {
		const parsedValue = Object.hasOwn(values, name) ? values[name] : undefined;
		if (parsedValue !== undefined) {
			present?.add(name);
			resolved[name] = coerceOrDefer(() => coerce(name, def, parsedValue), defer, `--${name}`);
			continue;
		}

		resolved[name] = def.type === "count" ? 0 : resolveDefault(def, `--${name}`);
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each own enumerable flag name receives its coerced value or default; TS cannot prove completion of `RawParsedFlags<F>` from writes indexed by `Object.entries`.
	return resolved as RawParsedFlags<F>;
}

/** What each `defaults` hook returned as {@link ExtensionDefaults.hints}, in hook order. */
type MissingHints = ReadonlyArray<NonNullable<ExtensionDefaults["hints"]>>;

/**
 * The end of a missing-value message: where else the value may be set, after the command line.
 * The flag's variables come first as one place, then every hook's hints for `name`. One place
 * follows `. You can also `; more are listed one per line. Empty when there is no other place.
 */
function settableIn(
	variables: string | ReadonlyArray<string> | undefined,
	hints: MissingHints | undefined,
	kind: "args" | "flags",
	name: string,
): string {
	const listed = [variables ?? []].flat();
	const places = [
		...(listed.length > 0 ? [`set environment variable ${listed.join(" or ")}`] : []),
		...(hints ?? []).flatMap((hint) => {
			const named = hint[kind];
			// hasOwn: a flag named `constructor` must not read Object.prototype as its hint.
			return named && Object.hasOwn(named, name) ? (named[name] ?? []) : [];
		}),
	].filter((place) => place.trim() !== "");
	if (places.length < 2) {
		return places.length === 1 ? `. You can also ${places[0]}` : "";
	}
	return `. You can also:\n${places.map((place) => `  - ${place}`).join("\n")}`;
}

/**
 * Validate required flags against already-resolved flag values. A required list given an
 * empty one, as `--tags ""` or `[]` gives it, is missing.
 */
function validateRequiredFlags<F extends FlagsDef>(
	flagsDef: F,
	resolvedFlags: RawParsedFlags<F>,
	hints?: MissingHints,
	sources?: Readonly<Record<string, ValueSource>>,
): void {
	for (const [name, def] of flagEntries(flagsDef)) {
		if (def.required === true && def.default === undefined) {
			const value = resolvedFlags[name];
			if (value === undefined || (def.multiple && Array.isArray(value) && value.length === 0)) {
				const names = def.flags ? listedMembers(def.flags) : [name];
				// A group is satisfied through a member's variable; hidden members stay unnamed.
				const variables = def.flags
					? Object.values(def.flags).flatMap((member) => (member.hidden ? [] : (member.env ?? [])))
					: def.env;
				throw new CrustError(
					"VALIDATION",
					(names.length === 1
						? `Missing required flag "--${names[0]}"`
						: `Missing one of the required flags ${quoteFlags(names)}`) +
						// A supplied empty list: neither the variable nor a stored value applies to it.
						(sources?.[name] === undefined ? settableIn(variables, hints, "flags", name) : ""),
				);
			}
		}
	}
}

/** A group's members that its errors may name: hidden ones are left out. */
function listedMembers(members: Readonly<Record<string, FlagDef>>): Array<string> {
	return Object.entries(members)
		.filter(([, member]) => !member.hidden)
		.map(([name]) => name);
}

/** `"--org-id", "--all"` */
function quoteFlags(names: ReadonlyArray<string>): string {
	return names.map((name) => `"--${name}"`).join(", ");
}

/**
 * Check each given flag's `requires`. A flag counts as given with a value from any source
 * but its default, other than a boolean's `false` and a repeatable flag's empty list.
 */
function validateRequires(
	flagsDef: FlagsDef,
	flags: Readonly<RawParsedFlags<FlagsDef>>,
	sources: Readonly<Record<string, ValueSource>>,
): void {
	const given = (name: string) => {
		const source = sources[name];
		const value = flags[name];
		const def = flagsDef[name];
		const unset =
			(def?.type === "boolean" && value === false) ||
			(def?.multiple === true && Array.isArray(value) && value.length === 0);
		return source !== undefined && source !== "default" && value !== undefined && !unset;
	};
	for (const [name, def] of flagEntries(flagsDef)) {
		if (!def.requires || !given(name)) {
			continue;
		}
		const needed = def.requires.find((required) => !given(required));
		if (needed === undefined) {
			continue;
		}
		const members = flagsDef[needed]?.flags;
		const names = members ? listedMembers(members) : [needed];
		const target = names.length === 1 ? quoteFlags(names) : `one of ${quoteFlags(names)}`;
		throw new CrustError("VALIDATION", `Flag "--${name}" requires ${target}`);
	}
}

/**
 * Validate required args against already-resolved argument values.
 */
function validateRequiredArgs<A extends ArgsDef>(
	argsDef: A,
	resolvedArgs: RawParsedArgs<A>,
	hints?: MissingHints,
	sources?: Readonly<Record<string, ValueSource>>,
): void {
	for (const def of argsDef) {
		if (def.required !== true || def.default !== undefined) {
			continue;
		}
		// SAFETY: name comes from the same argument definitions that produced this mapped result.
		const value = resolvedArgs[def.name as keyof typeof resolvedArgs];
		const missing = def.variadic
			? !Array.isArray(value) || value.length === 0
			: value === undefined;
		// It reads nothing before `--`, so say where its value goes.
		const hint = def.variadic === "afterDoubleDash" ? ' (pass it after "--")' : "";
		if (missing) {
			throw new CrustError(
				"VALIDATION",
				// A supplied empty list: a stored value does not apply to an argument that was given.
				`Missing required argument "<${def.name}>"${hint}${sources?.[def.name] === undefined ? settableIn(undefined, hints, "args", def.name) : ""}`,
			);
		}
	}
}

/**
 * Resolve positional argument definitions against the parsed positional tokens.
 * Handles variadic args, coercion, and default values. A `variadic: "afterDoubleDash"`
 * argument reads `afterDoubleDash` instead of `positionals`. A variadic argument in
 * `supplied` that gets no values is an empty list, not its default.
 *
 * Never throws for missing required values; {@link validateParsed} enforces
 * required constraints.
 */
function resolveArgs<A extends ArgsDef, V>(
	argsDef: A,
	positionals: ReadonlyArray<V>,
	coerce: (def: ArgDef, value: V, label: string, index?: number) => ParsedArgValue,
	defer?: DeferValueError,
	afterDoubleDash: ReadonlyArray<V> = [],
	supplied?: ReadonlySet<string>,
) {
	const resolved: Record<string, ParsedArgValue> = {};
	let index = 0;

	for (const def of argsDef) {
		const { name } = def;
		const label = `<${name}>`;
		// A name `Object.prototype` has, such as `__proto__` or `toString`, is defined: assigning it would
		// set the prototype, or throw where the inherited property is read-only.
		if (name in resolved) {
			Object.defineProperty(resolved, name, {
				value: undefined,
				writable: true,
				enumerable: true,
				configurable: true,
			});
		} else {
			resolved[name] = undefined;
		}

		if (def.variadic) {
			const remaining =
				def.variadic === "afterDoubleDash" ? afterDoubleDash : positionals.slice(index);
			// Supplied values replace the scalar default; omission yields it as the only element.
			resolved[name] =
				remaining.length === 0 && def.default !== undefined && !supplied?.has(name)
					? [resolveDefault(def, label)]
					: coerceOrDefer(() => remaining.map((v, i) => coerce(def, v, label, i)), defer, label);
			if (def.variadic !== "afterDoubleDash") {
				index = positionals.length;
			}
		} else if (index < positionals.length) {
			resolved[name] = coerceOrDefer(
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `noUncheckedIndexedAccess` types this in-bounds read as possibly `undefined`, and `V` may itself include `undefined`, so a value test cannot stand in for the bounds check above.
				() => coerce(def, positionals[index] as V, label),
				defer,
				label,
			);
			index++;
		} else {
			resolved[name] = resolveDefault(def, label);
		}
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each argument name the loop visits receives an own data property holding its coerced value or default; TS cannot prove completion of `RawParsedArgs<A>` from writes indexed by those names.
	return { args: resolved as RawParsedArgs<A>, consumed: index };
}

/** One flag occurrence read from an argv token. */
interface FlagOccurrence {
	readonly spelling: FlagSpelling;
	readonly value: string | boolean;
}

/**
 * A flag token resolved against a command's spelling table. `pending` is a
 * value-taking flag that ends the token, so it reads the next argv token.
 */
interface FlagToken {
	readonly occurrences: ReadonlyArray<FlagOccurrence>;
	readonly pending?: FlagSpelling;
}

function unknownFlag(token: string, flag: string): CrustError {
	return new CrustError("PARSE", `Unknown flag "${token}"`, { flag, reason: "unknown-flag" });
}

function unexpectedValue({ canonicalName: flag, negatable }: FlagSpelling): CrustError {
	const hint = negatable ? `write --${flag} or --no-${flag}` : `write --${flag}, or leave it out`;
	return new CrustError("PARSE", `Flag "--${flag}" does not take a value; ${hint}`, {
		flag,
		reason: "unexpected-value",
	});
}

/**
 * Match one argv token against a command's spelling table: `--name`,
 * `--name=value`, `--no-<long spelling>` for negatable booleans, and short
 * clusters (`-fc 3`, `-ovalue`). Shared by the parser, which throws the
 * returned error, and the router, which stops at it.
 *
 * @returns `undefined` for a token that is not a flag (`-`, `--`, or no leading dash)
 */
export function matchFlagToken(
	spellings: ReadonlyMap<string, FlagSpelling>,
	token: string,
): FlagToken | CrustError | undefined {
	if (token.length < 2 || !token.startsWith("-") || token === "--") {
		return undefined;
	}

	if (token[1] !== "-") {
		const occurrences: Array<FlagOccurrence> = [];
		let index = 1;
		// A short is one code point; an astral one spans two UTF-16 units.
		for (const short of token.slice(1)) {
			index += short.length;
			const spelling = spellings.get(short);
			// A stray `-` would print as `--`, which reads as the separator; name the whole token instead.
			if (!spelling) {
				return unknownFlag(short === "-" ? token : `-${short}`, short);
			}
			if (!flagTakesValue(spelling.def)) {
				// `=` declared as a short is the next flag of the cluster, not a value.
				if (token[index] === "=" && !spellings.has("=")) {
					return new CrustError("PARSE", `Flag "-${short}" does not take a value.`, {
						flag: spelling.canonicalName,
						reason: "unexpected-value",
					});
				}
				occurrences.push({ spelling, value: true });
				continue;
			}
			// A value-taking short takes the rest of the cluster (`-ovalue`), else the next token.
			if (index === token.length) {
				return { occurrences, pending: spelling };
			}
			occurrences.push({ spelling, value: token.slice(index) });
			break;
		}
		return { occurrences };
	}

	// Spellings are non-empty and never contain "=", so `=` right after the dashes is part of the name.
	const eq = token.indexOf("=", 3);
	const name = eq === -1 ? token.slice(2) : token.slice(2, eq);
	const value = eq === -1 ? undefined : token.slice(eq + 1);
	const spelling = spellings.get(name);
	if (spelling && spelling.kind !== "short") {
		if (flagTakesValue(spelling.def)) {
			return value === undefined
				? { occurrences: [], pending: spelling }
				: { occurrences: [{ spelling, value }] };
		}
		if (value !== undefined) {
			return unexpectedValue(spelling);
		}
		return { occurrences: [{ spelling, value: true }] };
	}

	const base = name.startsWith("no-") ? spellings.get(name.slice(3)) : undefined;
	if (base && base.kind !== "short" && base.def.type === "boolean") {
		if (!base.negatable) {
			return new CrustError(
				"PARSE",
				`Flag "--${base.canonicalName}" does not support negation ("--${name}")`,
			);
		}
		if (value !== undefined) {
			return unexpectedValue(base);
		}
		return { occurrences: [{ spelling: base, value: false }] };
	}

	return unknownFlag(`--${name}`, name);
}

/**
 * Record one occurrence under its canonical name; `multiple` keeps argv order across spellings.
 * A group member's is recorded under the group, where a second member is a conflict.
 */
function addFlagValue(
	values: Record<string, ArgvFlagValue | undefined>,
	{ canonicalName, def, group }: FlagSpelling,
	value: string | boolean,
): void {
	if (group !== undefined) {
		const existing = values[group];
		if (existing?.kind === "invalid") {
			return;
		}
		values[group] =
			existing?.kind === "member" && existing.flag !== canonicalName
				? {
						kind: "invalid",
						error: exclusiveConflict(`"--${existing.flag}"`, `"--${canonicalName}"`),
					}
				: {
						kind: "member",
						flag: canonicalName,
						def,
						value:
							typeof value === "boolean" ? { kind: "boolean", value } : { kind: "string", value },
					};
		return;
	}
	const existing = values[canonicalName];
	if (def.type === "count") {
		values[canonicalName] = {
			kind: "count",
			value: (existing?.kind === "count" ? existing.value : 0) + 1,
		};
	} else if (typeof value === "boolean") {
		if (def.multiple && existing?.kind === "boolean" && Array.isArray(existing.value)) {
			existing.value.push(value);
		} else {
			values[canonicalName] = { kind: "boolean", value: def.multiple ? [value] : value };
		}
	} else if (def.multiple && existing?.kind === "string" && Array.isArray(existing.value)) {
		existing.value.push(value);
	} else {
		values[canonicalName] = { kind: "string", value: def.multiple ? [value] : value };
	}
}

/**
 * Split argv into positionals and canonical flag values, in argv order.
 * Strict: the first malformed flag token throws. Lenient, for {@link recoverArgvFlags}: a
 * malformed token is skipped whole, and a word refused as a flag's value is read as a token
 * of its own.
 */
function tokenizeArgv(command: CommandNode, argv: ReadonlyArray<string>, lenient: boolean) {
	const positionals: Array<string> = [];
	const flagValues: Record<string, ArgvFlagValue | undefined> = {};
	const passthrough = command.args.at(-1)?.variadic === "passthrough";
	const words = argv.entries();
	// A word a lenient read refused as a flag's value. Carried, not read again: argv is read once per element.
	let refused: IteratorResult<[number, string]> | undefined;
	for (let word = words.next(); !word.done; word = refused ?? words.next()) {
		refused = undefined;
		const [index, arg] = word.value;
		// A hole in a sparse argv: a strict read stops at the bad token before one, a lenient read reads on.
		if (lenient && arg === undefined) {
			continue;
		}
		// POSIX guideline 10: every token after the first `--` is an operand
		// (https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02).
		if (arg === "--") {
			// Not `push(...)`: spreading a long argv overflows the call stack.
			return {
				positionals: positionals.concat(argv.slice(index + 1)),
				separatorIndex: positionals.length,
				flagValues,
			};
		}

		const token = matchFlagToken(command.flagSpellings, arg);
		if (token === undefined) {
			// POSIX stop mode: from the first positional on, every word is kept as typed.
			// No positional precedes this one, so the tail is the whole list.
			if (passthrough) {
				const rest = argv.slice(index);
				return { positionals: rest, separatorIndex: rest.length, flagValues };
			}
			positionals.push(arg);
			continue;
		}
		if (token instanceof CrustError) {
			if (lenient) {
				continue;
			}
			throw token;
		}
		if (!token.pending) {
			for (const { spelling, value } of token.occurrences) {
				addFlagValue(flagValues, spelling, value);
			}
			continue;
		}

		const flag = token.pending.canonicalName;
		const { type } = token.pending.def;
		// Taking the next entry consumes the value: the loop resumes after it.
		const following = words.next();
		const value = following.done ? undefined : following.value[1];
		// A next token starting with "-" more likely means a forgotten value; a lone `-` (stdin)
		// is a value, and so is a negative number for a numeric flag.
		const negative = (type === "number" || type === "integer") && DECIMAL.test(value ?? "");
		if (value === undefined || (value.length > 1 && value.startsWith("-") && !negative)) {
			if (lenient) {
				refused = following;
				continue;
			}
			const hint =
				value === undefined ? "" : `; to pass a value starting with "-", write --${flag}=<value>`;
			throw new CrustError("PARSE", `Missing value for flag "--${flag}"${hint}`, {
				flag,
				reason: "missing-value",
			});
		}
		// Only now: a lenient read drops a cluster missing its last short's value whole.
		for (const occurrence of token.occurrences) {
			addFlagValue(flagValues, occurrence.spelling, occurrence.value);
		}
		addFlagValue(flagValues, token.pending, value);
	}
	return { positionals, separatorIndex: positionals.length, flagValues };
}

// `Array.isArray` alone narrows a structured value to `any[]`.
function isOccurrenceArray(
	value: RunInputValue | undefined,
): value is ReadonlyArray<RunInputValue> {
	return Array.isArray(value);
}

/** What a typed value of each type must be, worded like argv's `Expected a number for --port.` */
const STRUCTURED_EXPECTATIONS: Readonly<Record<FlagDef["type"], string>> = {
	string: "a string",
	path: "a string",
	number: "a number",
	integer: "an integer",
	count: "a count",
	exclusive: "{ flag, value }",
	boolean: "a boolean",
	url: "a URL",
	json: "a JSON value",
};

function validateStructuredValue(def: ArgDef | FlagDef, value: RunInputValue, label: string): void {
	const type = def.schema ? (def.type === "boolean" ? "boolean" : "string") : def.type;
	let valid: boolean;
	if (type === "url") {
		valid = isUrl(value);
	} else if (type === "count") {
		valid = Number.isSafeInteger(value) && Number(value) >= 0;
	} else {
		const primitive = type === "path" ? "string" : type === "integer" ? "number" : type;
		valid = typeof value === primitive;
	}
	if (!valid) {
		throw new CrustError("PARSE", `Expected ${STRUCTURED_EXPECTATIONS[type]} for ${label}.`);
	}
	if (typeof value === "number") {
		checkNumber(def, value, label);
	}
}

/** Validate supplied structured values before applying transforms. */
function coerceStructuredValue(
	def: ArgDef | FlagDef,
	value: RunInputValue,
	label: string,
	index?: number,
): ParsedArgValue {
	// Typed input admits values JSON cannot carry (`NaN`, a cycle, a nested `URL`); the action
	// and the schema get a checked copy.
	if (def.type === "json") {
		try {
			return parseJsonValue(value);
		} catch (error) {
			// Another error, such as one a getter in the value throws, is passed on.
			if (!(error instanceof JsonValueError)) {
				throw error;
			}
			throw new CrustError("PARSE", `Expected ${STRUCTURED_EXPECTATIONS.json} for ${label}.`);
		}
	}
	// A string for a string or path definition is a text token, valid as given; every other
	// value is validated and arrives native.
	if (typeof value === "string" && (def.type === "string" || def.type === "path")) {
		return coerceToken(def, value, label, index);
	}
	validateStructuredValue(def, value, label);
	return value;
}

function coerceStructuredFlag(name: string, def: FlagDef, value: RunInputValue): ParsedFlagValue {
	const label = `--${name}`;
	if (def.flags) {
		const given =
			typeof value === "object" && value !== null && !isOccurrenceArray(value) && !isUrl(value)
				? value
				: undefined;
		const { flag, value: memberInput } = given ?? {};
		const member =
			typeof flag === "string" && Object.hasOwn(def.flags, flag) ? def.flags[flag] : undefined;
		if (given === undefined || typeof flag !== "string" || member === undefined) {
			throw new CrustError(
				"PARSE",
				`Expected ${STRUCTURED_EXPECTATIONS.exclusive} for ${label}, with flag one of: ${listedMembers(def.flags).join(", ")}`,
			);
		}
		const boolean = member.type === "boolean";
		const otherKey = Object.keys(given).some((key) => key !== "flag" && key !== "value");
		if (otherKey || boolean !== (memberInput === undefined)) {
			throw new CrustError(
				"PARSE",
				`Expected ${boolean ? `{ flag: "${flag}" }` : `{ flag: "${flag}", value }`} for ${label}`,
			);
		}
		return memberValue(flag, member, memberInput, (memberName, memberDef, input) =>
			input === undefined ? true : coerceStructuredFlag(memberName, memberDef, input),
		);
	}
	// Only multiple flags interpret arrays as occurrences; scalar JSON can itself be an array.
	if (def.multiple) {
		if (!isOccurrenceArray(value)) {
			throw new CrustError("PARSE", `Expected an occurrence array for ${label}`);
		}
		// Unlike `.map()`, `Array.from` visits a hole, which then fails as a missing value.
		return Array.from(value, (item, i) => coerceStructuredValue(def, item, label, i));
	}
	return coerceStructuredValue(def, value, label);
}

/** A positional's text, converted as the same word on the command line. */
function coerceTextArg(
	def: ArgDef,
	value: RunInputValue,
	label: string,
	index?: number,
): ParsedArgValue {
	if (typeof value !== "string") {
		throw new CrustError("PARSE", `Expected ${STRUCTURED_EXPECTATIONS.string} for ${label}.`);
	}
	return coerceToken(def, value, label, index);
}

/** A flag's bound text in the shape argv tokens produce; see {@link textFlagValue}. */
function textFlagInput(name: string, def: FlagDef, value: RunInputValue): ArgvFlagValue {
	const label = `--${name}`;
	if (def.type === "count" || def.flags) {
		throw new CrustError("PARSE", `Flag "${label}" has no text form; bind it with bindInput.`);
	}
	// Like an environment value: the command line has no word for a boolean flag's value.
	if (!def.multiple) {
		if (typeof value !== "string") {
			throw new CrustError("PARSE", `Expected ${STRUCTURED_EXPECTATIONS.string} for ${label}.`);
		}
		return textFlagValue(name, def, value);
	}
	if (!isOccurrenceArray(value)) {
		throw new CrustError("PARSE", `Expected an occurrence array for ${label}`);
	}
	const words: ReadonlyArray<RunInputValue> = value;
	if (!words.every((word): word is string => typeof word === "string")) {
		throw new CrustError("PARSE", `Expected ${STRUCTURED_EXPECTATIONS.string} for ${label}.`);
	}
	return textFlagValue(name, def, splitOccurrences(words, def.delimiter));
}

/**
 * Frozen value sources for definitions: `source(name)` for a supplied one, else `default`
 * when it declares one; definitions without a value are left out.
 */
function valueSources(
	definitions: ReadonlyArray<readonly [string, ArgDef | FlagDef]>,
	source: (name: string) => ValueSource | undefined,
): Readonly<Record<string, ValueSource>> {
	const entries: Array<[string, ValueSource]> = [];
	for (const [name, def] of definitions) {
		const chosen = source(name) ?? (def.default === undefined ? undefined : "default");
		if (chosen) {
			entries.push([name, chosen]);
		}
	}
	return sourceRecord(entries);
}

/**
 * A frozen record without a prototype, so `sources[name]` reads `undefined` for an unset name
 * such as `toString`.
 */
export function sourceRecord(
	entries: Iterable<readonly [string, ValueSource]>,
): Readonly<Record<string, ValueSource>> {
	// Without a prototype, assigning `__proto__` adds a key; dropping the prototype of a filled record costs more than filling it.
	const record: Record<string, ValueSource> = {};
	Object.setPrototypeOf(record, null);
	for (const [name, source] of entries) {
		record[name] = source;
	}
	return Object.freeze(record);
}

/** Both front doors share binding, defaults, and canonical flag validation. */
function bind<A extends ArgsDef, F extends FlagsDef, V, W>(
	command: CommandNode & { args: A; effectiveFlags: F },
	positionals: ReadonlyArray<V>,
	flagValues: Readonly<Record<string, W | undefined>>,
	coerceArg: (def: ArgDef, value: V, label: string, index?: number) => ParsedArgValue,
	coerceFlag: (name: string, def: FlagDef, value: W) => ParsedFlagValue,
	defer?: DeferValueError,
	afterDoubleDash?: ReadonlyArray<V>,
	suppliedArgs?: ReadonlySet<string>,
) {
	// Flags given a value, so an omission that resolves to a default never orders as supplied.
	const present = new Set<string>();
	const flags = resolveFlags(command.effectiveFlags, flagValues, coerceFlag, defer, present);
	return {
		...resolveArgs(command.args, positionals, coerceArg, defer, afterDoubleDash, suppliedArgs),
		flags,
		present,
	};
}

// ────────────────────────────────────────────────────────────────────────────
// parseArgs — Main parsing function
// ────────────────────────────────────────────────────────────────────────────

/**
 * Parse argv against a command's arg/flag definitions.
 *
 * Tokenizes argv against the command's flag spellings (strict: unknown or
 * malformed flags throw), then applies positional arg mapping, type
 * coercion, alias expansion, default values, and variadic args.
 *
 * Never throws for missing required values or for invalid values (type
 * coercion, `choices`, `parse`, env fallbacks). The first value error is
 * recorded in `valueErrors`, its definition is left unset (not defaulted), and
 * {@link validateParsed} throws it after extensions have had a chance to
 * handle an invocation (e.g. `--help`, `--version`).
 *
 * Tokens after the first `--` are never flags. They fill the declared arguments left
 * empty, unless the last argument is `variadic: "afterDoubleDash"`: then only that
 * argument reads them, and earlier arguments read only tokens before `--`. With a
 * `variadic: "passthrough"` last argument, flags are read only before the first
 * positional; every word from there on is a positional, `--` included.
 *
 * @param command - The command whose arg/flag definitions drive the parsing
 * @param argv - The argv array to parse (typically `process.argv.slice(2)`)
 * @param env - Environment consulted for `FlagDef.env` fallbacks; pass `{}` to parse without one
 * @returns Parsed args, flags, excessArgs (positional words no declared argument took), each value's source, and any deferred valueErrors
 * @throws {CrustError} On malformed argv: unknown flags, a missing option value, a value given to a
 *   boolean or count flag, or `--no-<name>` for a flag that is not negatable
 */
export function parseArgs<A extends ArgsDef = ArgsDef, F extends FlagsDef = FlagsDef>(
	command: CommandNode & { args: A; effectiveFlags: F },
	argv: Array<string>,
	env: FlagEnvironment = process.env,
): ArgvParseResult<A, F> {
	const tokens = tokenizeArgv(command, argv, false);
	const { separatorIndex, flagValues } = tokens;
	// An `"afterDoubleDash"` argument reads the tokens after `--`; the others read the ones before it.
	const lastArg = command.args.at(-1);
	const split = lastArg?.variadic === "afterDoubleDash";
	const positionals = split ? tokens.positionals.slice(0, separatorIndex) : tokens.positionals;
	const afterDoubleDash = split ? tokens.positionals.slice(separatorIndex) : [];
	const valueErrors = new Map<string, CrustError>();
	const flagInput = applyEnvAndDelimiter(command.effectiveFlags, flagValues, env);
	const { args, flags, consumed, present } = bind(
		command,
		positionals,
		flagInput,
		coerceToken,
		coerceFlagValue,
		(error, label) => valueErrors.set(label, error),
		afterDoubleDash,
	);
	// Declared arguments take one positional each (a variadic, last, takes the rest).
	const suppliedArgs = new Set<string>();
	let taken = 0;
	for (const { name, variadic } of command.args) {
		if (taken === positionals.length) {
			break;
		}
		if (variadic !== "afterDoubleDash") {
			suppliedArgs.add(name);
			taken++;
		}
	}
	if (split && afterDoubleDash.length > 0) {
		suppliedArgs.add(lastArg.name);
	}
	const sources = Object.freeze({
		args: valueSources(
			command.args.map((def) => [def.name, def] as const),
			(name) => (suppliedArgs.has(name) ? "argv" : undefined),
		),
		// argv > env > default, as applyEnvAndDelimiter chose. Presence is read before
		// delimiter splitting, so `--tags ""` counts as argv.
		flags: valueSources(flagEntries(command.effectiveFlags), (name) => {
			if (Object.hasOwn(flagValues, name)) {
				return "argv";
			}
			return Object.hasOwn(flagInput, name) && flagInput[name] !== undefined ? "env" : undefined;
		}),
	});
	// `flagValues` keys follow first occurrence in argv. Environment values have no
	// position; sorting them keeps the order independent of declaration order.
	const envFlags = [...present].filter((name) => !Object.hasOwn(flagValues, name));
	envFlags.sort();
	return {
		args,
		flags,
		excessArgs: positionals.slice(consumed),
		flagOrder: [...Object.keys(flagValues).filter((name) => present.has(name)), ...envFlags],
		...(suppliedArgs.size > 0 && { suppliedArgs }),
		sources,
		...(valueErrors.size > 0 && { valueErrors }),
	};
}

/**
 * The flags a command line gave, for `onError` after routing or {@link parseArgs} failed on it:
 * each flag argv supplied whose value converts, under its canonical name, with `argv` as its
 * source. A malformed token gives nothing, and neither does a value that fails conversion.
 * Positionals, environment fallbacks, and defaults are not resolved, so no definition the
 * command line did not name runs its `parse`.
 */
export function recoverArgvFlags(
	command: CommandNode,
	argv: ReadonlyArray<string>,
): Pick<ArgvParseResult, "flags" | "sources"> {
	// No environment: only the delimiter splitting of what argv gave.
	const given = applyEnvAndDelimiter(
		command.effectiveFlags,
		tokenizeArgv(command, argv, true).flagValues,
		{},
	);
	const flags: Record<string, ParsedFlagValue> = {};
	const sources: Array<[string, ValueSource]> = [];
	for (const [name, def] of flagEntries(command.effectiveFlags)) {
		const value = Object.hasOwn(given, name) ? given[name] : undefined;
		if (value === undefined) {
			continue;
		}
		try {
			flags[name] = coerceFlagValue(name, def, value);
			sources.push([name, "argv"]);
		} catch {
			// As a skipped token: the failure being reported is the one that stopped the invocation.
		}
	}
	return {
		flags: Object.freeze(flags),
		sources: Object.freeze({ args: sourceRecord([]), flags: sourceRecord(sources) }),
	};
}

/**
 * Convert one declared value from its text, as the text of a flag's `env` variable is converted,
 * with the caller's words for it in errors.
 *
 * A `multiple` definition's `delimiter` splits the text, dropping empty segments; each text then
 * goes through `choices`, and `parse` or built-in coercion. Text that holds no value (none, an
 * empty boolean, or one that splits into no occurrences) takes the `default`. Then `required`,
 * then the definition's Standard Schema, which receives what a flag's would: a `multiple` value
 * as an array.
 *
 * A `path` text or default resolves against the working directory, `~` expanded, whatever file
 * `subject` names. Only the keys above are read: the caller chooses the text, so `env`,
 * `requires` and a flag's spellings are not.
 *
 * @param text - The text to convert, or `undefined` for none
 * @param subject - What an error calls the value, such as `"region" in acme.config.json`
 * @returns The value in a record: a `parse` result that has a `then` is not awaited
 * @throws {CrustError} `DEFINITION`, outside built artifacts, for an empty `delimiter`; `PARSE`
 *   for text that does not convert; `VALIDATION` for a missing required value or a failed schema
 *   result. Built-in conversion messages name `subject` and never repeat the text. A `parse`
 *   function's message and cause, a schema's issue messages and paths, and an error the schema
 *   throws are passed on as written and may repeat it.
 */
export async function parseValue<const D extends Exclude<FlagDef, { type: "count" | "exclusive" }>>(
	def: D & LocalValueBrand<D> & UnknownKeysBrand<D, FlagDef>,
	text: string | undefined,
	subject: string,
): Promise<{ value: InferFlagValue<D> }> {
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkDelimiter(def, subject);
	}
	// What a flag's variable holds, as `envVariable` and `envFlagValue` read it: an empty boolean
	// is unset, and so is text that splits into no occurrences.
	const occurrences =
		text === undefined || (text === "" && def.type === "boolean")
			? []
			: def.multiple
				? splitOccurrences([text], def.delimiter)
				: [text];
	const coerce = (raw: string, index?: number) =>
		// A boolean's schema receives the boolean, which `coerceToken` leaves as text.
		def.type === "boolean" ? coerceBoolean(raw, subject) : coerceToken(def, raw, subject, index);
	const [first] = occurrences;
	let value: unknown =
		first === undefined
			? resolveDefault(def, subject)
			: def.multiple
				? occurrences.map((raw, index) => coerce(raw, index))
				: coerce(first);
	if (value === undefined && def.required === true && def.default === undefined) {
		throw new CrustError("VALIDATION", `Missing required ${subject}`);
	}
	if (def.schema !== undefined) {
		const issues: Array<ValidationIssue> = [];
		const result = await runSchema(def.schema, value, [], issues);
		if (!result.ok) {
			const lines = issues.map(
				(issue) => `  - ${issue.path === "" ? "" : `${issue.path}: `}${issue.message}`,
			);
			throw new CrustError("VALIDATION", `Invalid ${subject}:\n${lines.join("\n")}`, { issues });
		}
		value = result.value;
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The steps above are the ones InferFlagValue describes; TypeScript cannot relate them to the erased definition.
	return { value: value as InferFlagValue<D> };
}

/** Only named records can supply a later positional while omitting an earlier one. */
function positionalGap(argument: string, omitted: string): CrustError {
	return new CrustError(
		"PARSE",
		`Argument <${argument}> cannot be provided after omitted argument <${omitted}>`,
		{ argument, reason: "positional-gap" },
	);
}

/**
 * Bind typed input without producing argv; the path alone selects the command.
 * Sources follow argv's order: a supplied value, then the flag's `env` binding,
 * then its default. Like {@link parseArgs}, an invalid environment value is
 * deferred to `valueErrors`; invalid supplied values throw.
 *
 * @param env - Environment consulted for omitted flags' `FlagDef.env` fallbacks; none by default
 *   (invocations pass `process.env`)
 * @param text - Supplied values are text, converted as the same words on the command line
 */
export function parseStructured<A extends ArgsDef = ArgsDef, F extends FlagsDef = FlagsDef>(
	command: CommandNode & { args: A; effectiveFlags: F },
	input: RunInputPayload,
	env: FlagEnvironment = {},
	text = false,
): ArgvParseResult<A, F> {
	const { args: inputArgs, flags: inputFlags } = input;
	const positionals: Array<RunInputValue> = [];
	const afterDoubleDash: Array<RunInputValue> = [];
	const suppliedArgs = new Set<string>();
	let omittedArgument: string | undefined;
	for (const definition of command.args) {
		const value =
			inputArgs && Object.hasOwn(inputArgs, definition.name)
				? inputArgs[definition.name]
				: undefined;
		if (value === undefined) {
			omittedArgument = definition.name;
			continue;
		}
		// Argv gives it after `--`, so it never follows the arguments before it.
		const afterSeparator = definition.variadic === "afterDoubleDash";
		const target = afterSeparator ? afterDoubleDash : positionals;
		if (omittedArgument !== undefined && !afterSeparator) {
			throw positionalGap(definition.name, omittedArgument);
		}
		if (definition.variadic) {
			if (!isOccurrenceArray(value)) {
				throw new CrustError("PARSE", `Expected an occurrence array for <${definition.name}>`);
			}
			target.push(...value);
		} else {
			// A non-variadic JSON array is one positional value.
			target.push(value);
		}
		// `[]` for a variadic argument is an empty list, not an omission.
		suppliedArgs.add(definition.name);
	}
	// Only named records carry argument names to validate; argv has positional tokens.
	for (const name of Object.keys(inputArgs ?? {})) {
		if (
			!command.args.some((definition) => definition.name === name) &&
			inputArgs?.[name] !== undefined
		) {
			throw new CrustError("PARSE", `Unknown argument "${name}"`, {
				argument: name,
				reason: "unknown-argument",
			});
		}
	}
	// Validate supplied canonical names, including keys retired by same-ID replacement.
	for (const name of Object.keys(inputFlags ?? {})) {
		// Read known values only during binding, so own getters run once.
		// hasOwn prevents inherited Object.prototype keys becoming ghost flags.
		if (!Object.hasOwn(command.effectiveFlags, name) && inputFlags?.[name] !== undefined) {
			throw new CrustError("PARSE", `Unknown flag "--${name}"`, {
				flag: name,
				reason: "unknown-flag",
			});
		}
	}
	// Each known value is read once here, so own getters run once.
	// Text (bound or from the environment) converts like argv; anything else is a typed value.
	const flagValues: Record<
		string,
		| { readonly kind: "text"; readonly value: ArgvFlagValue }
		| { readonly kind: "structured"; readonly value: RunInputValue }
	> = {};
	const omitted: FlagsDef = {};
	for (const [name, def] of flagEntries(command.effectiveFlags)) {
		const value = inputFlags && Object.hasOwn(inputFlags, name) ? inputFlags[name] : undefined;
		if (value === undefined) {
			omitted[name] = def;
		} else if (!text) {
			flagValues[name] = { kind: "structured", value };
		} else {
			flagValues[name] = { kind: "text", value: textFlagInput(name, def, value) };
		}
	}
	const fromEnv = new Set<string>();
	for (const [name, value] of Object.entries(applyEnvAndDelimiter(omitted, {}, env))) {
		if (value === undefined) {
			continue;
		}
		flagValues[name] = { kind: "text", value };
		fromEnv.add(name);
	}
	const valueErrors = new Map<string, CrustError>();
	const { args, flags, present } = bind(
		command,
		positionals,
		flagValues,
		text ? coerceTextArg : coerceStructuredValue,
		(name, def, flagValue) =>
			flagValue.kind === "text"
				? coerceFlagValue(name, def, flagValue.value)
				: coerceStructuredFlag(name, def, flagValue.value),
		(error, label) => {
			if (!label.startsWith("--") || !fromEnv.has(label.slice(2))) {
				throw error;
			}
			valueErrors.set(label, error);
		},
		afterDoubleDash,
		suppliedArgs,
	);
	// Key order stands in for command-line order; environment values follow, sorted, as on argv.
	const envFlags = [...fromEnv].filter((name) => present.has(name));
	envFlags.sort();
	const flagOrder = [
		...Object.keys(inputFlags ?? {}).filter((name) => present.has(name) && !fromEnv.has(name)),
		...envFlags,
	];
	return {
		args,
		flags,
		excessArgs: [],
		flagOrder,
		...(suppliedArgs.size > 0 && { suppliedArgs }),
		sources: Object.freeze({
			args: valueSources(
				command.args.map((def) => [def.name, def] as const),
				(name) => (suppliedArgs.has(name) ? "run" : undefined),
			),
			flags: valueSources(flagEntries(command.effectiveFlags), (name) =>
				present.has(name) ? (fromEnv.has(name) ? "env" : "run") : undefined,
			),
		}),
		...(valueErrors.size > 0 && { valueErrors }),
	};
}

/** Supplied values that argv did not already give. */
function unboundInput(
	record: RunInputPayload["args"],
	given: Readonly<Record<string, ValueSource>>,
) {
	return Object.fromEntries(
		Object.entries(record ?? {}).filter(
			([name, value]) => value !== undefined && given[name] !== "argv",
		),
	);
}

function pickBound(
	bound: Record<string, ParsedArgValue>,
	names: Readonly<Record<string, RunInputValue | undefined>>,
) {
	return Object.fromEntries(Object.keys(names).map((name) => [name, bound[name]]));
}

function reboundSources(
	original: Readonly<Record<string, ValueSource>>,
	names: Readonly<Record<string, RunInputValue | undefined>>,
	structuredSources: Readonly<Record<string, ValueSource>>,
): Readonly<Record<string, ValueSource>> {
	return sourceRecord([
		...Object.entries(original).filter(([name]) => !Object.hasOwn(names, name)),
		...Object.keys(structuredSources).map((name): [string, ValueSource] => [name, "bound"]),
	]);
}

/**
 * Bind structured input over a parse result, as `ExtensionContext.bindInput` and `bindText` do.
 * Values given on argv win; every other supplied key replaces the environment value,
 * default, typed `run()` value, or earlier bound value, converted as {@link parseStructured}
 * converts it. Supplied keys that argv already gave are dropped first, so their values are never
 * converted and cannot fail; values not replaced are kept without re-resolving defaults.
 *
 * @param parsed - The parse result to bind over: the invocation's, or an earlier binding's
 * @param text - Supplied values are text, converted as the same words on the command line
 * @throws {CrustError} `PARSE` on an unknown key, a positional argument supplied after an
 *   omitted earlier one, or a value that fails conversion (including a non-array value for
 *   a variadic argument or `multiple` flag)
 */
export function bindStructuredInput(
	command: CommandNode,
	parsed: ArgvParseResult,
	input: RunInputPayload,
	text = false,
): ArgvParseResult {
	return mergeConvertedInput(parsed, convertStructuredInput(command, parsed, input, text));
}

/** The supplied keys argv did not give, and their converted values. */
interface ConvertedInput {
	readonly inputArgs: Readonly<Record<string, RunInputValue | undefined>>;
	readonly inputFlags: Readonly<Record<string, RunInputValue | undefined>>;
	readonly structured: ArgvParseResult;
}

/**
 * The conversion half of {@link bindStructuredInput}: every check and conversion it makes, and
 * nothing bound. {@link mergeConvertedInput} binds the result, over `parsed` or a later binding
 * of it: a binding never changes which keys argv gave and only adds supplied positionals, so the
 * checks made here still hold there.
 */
export function convertStructuredInput(
	command: CommandNode,
	parsed: ArgvParseResult,
	input: RunInputPayload,
	text = false,
): ConvertedInput {
	const { sources } = parsed;
	const inputArgs = unboundInput(input.args, sources.args);
	const inputFlags = unboundInput(input.flags, sources.flags);
	// Typed `run()` order over the merged positionals, kept ones included.
	let omitted: string | undefined;
	for (const { name, variadic } of command.args) {
		if (!parsed.suppliedArgs?.has(name) && !Object.hasOwn(inputArgs, name)) {
			omitted = name;
		} else if (omitted !== undefined && variadic !== "afterDoubleDash") {
			throw positionalGap(name, omitted);
		}
	}
	// Bind only the supplied definitions; unknown keys still fail against the narrowed command.
	const structured = parseStructured(
		{
			...command,
			args: command.args.filter(({ name }) => Object.hasOwn(inputArgs, name)),
			effectiveFlags: Object.fromEntries(
				Object.entries(command.effectiveFlags).filter(([name]) => Object.hasOwn(inputFlags, name)),
			),
		},
		{ args: inputArgs, flags: inputFlags },
		{},
		text,
	);
	return { inputArgs, inputFlags, structured };
}

/** Bind what {@link convertStructuredInput} converted over `parsed`. */
export function mergeConvertedInput(
	parsed: ArgvParseResult,
	{ inputArgs, inputFlags, structured }: ConvertedInput,
): ArgvParseResult {
	const { sources } = parsed;
	// A replaced flag's environment value error no longer applies.
	const replaced = new Set(Object.keys(inputFlags).map((name) => `--${name}`));
	const valueErrors = new Map(
		[...(parsed.valueErrors ?? [])].filter(([label]) => !replaced.has(label)),
	);
	return {
		...parsed,
		// Spread, not assignment: an argument may be named `__proto__`.
		args: { ...parsed.args, ...pickBound(structured.args, inputArgs) },
		flags: { ...parsed.flags, ...pickBound(structured.flags, inputFlags) },
		// A later binding must not take a bound positional for omitted.
		suppliedArgs: new Set([...(parsed.suppliedArgs ?? []), ...(structured.suppliedArgs ?? [])]),
		sources: Object.freeze({
			args: reboundSources(sources.args, inputArgs, structured.sources.args),
			flags: reboundSources(sources.flags, inputFlags, structured.sources.flags),
		}),
		valueErrors,
	};
}

/**
 * Validate a parse result: its deferred value error first, then the command's
 * positional and required-value constraints.
 *
 * Separated from {@link parseArgs} so that middleware (e.g. `--help`) can
 * inspect the parse result before validation errors are surfaced.
 *
 * @param command - The command whose definitions drive the validation
 * @param parsed - The parse result from {@link parseArgs}
 * @param hints - Where `defaults` hooks said a value they could not supply may be set
 * @throws {CrustError} The first deferred value error (`PARSE`), or `VALIDATION` on
 *   unexpected positionals or missing required args or flags
 */
export function validateParsed<A extends ArgsDef = ArgsDef, F extends FlagsDef = FlagsDef>(
	command: CommandNode & { args: A; effectiveFlags: F },
	parsed: ArgvParseResult<A, F>,
	hints?: MissingHints,
): void {
	const [valueError] = parsed.valueErrors?.values() ?? [];
	if (valueError) {
		throw valueError;
	}
	if (parsed.excessArgs.length > 0) {
		throw new CrustError(
			"VALIDATION",
			`Unexpected positional argument${parsed.excessArgs.length === 1 ? "" : "s"}: ${parsed.excessArgs.map((arg) => JSON.stringify(arg)).join(", ")}`,
		);
	}

	validateRequiredArgs(command.args, parsed.args, hints, parsed.sources.args);
	if (flagsMayDeclare(command.effectiveFlags, "required")) {
		validateRequiredFlags(command.effectiveFlags, parsed.flags, hints, parsed.sources.flags);
	}
	if (flagsMayDeclare(command.effectiveFlags, "requires")) {
		validateRequires(command.effectiveFlags, parsed.flags, parsed.sources.flags);
	}
}
