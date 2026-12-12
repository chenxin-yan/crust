import { JsonValueError, parseJsonValue } from "@crustjs/utils/json";
import { isUrl } from "@crustjs/utils/url";

import type { CommandNode } from "../command/node.ts";
import { CrustError } from "../errors.ts";
import type {
	ArgDef,
	ArgsDef,
	FlagDef,
	FlagsDef,
	ParsedArgValue,
	ParsedFlagValue,
	RunInputPayload,
	RunInputValue,
	ValueSource,
} from "../types.ts";
import {
	applyEnvAndDelimiter,
	bind,
	checkNumber,
	coerceFlagValue,
	coerceToken,
	listedMembers,
	memberValue,
	sourceRecord,
	splitOccurrences,
	textFlagValue,
	valueSources,
} from "./parser.ts";
import type { ArgvFlagValue, ArgvParseResult, FlagEnvironment } from "./parser.ts";
import { flagEntries } from "./spellings.ts";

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
