import { CrustError } from "../errors.ts";
import type { DefinitionErrorDetails } from "../errors.ts";
import type { ArgDef, FlagDef, FlagsDef } from "../types.ts";
import type { FlagsInput } from "../validation/flags.brands.ts";

// Array-index keys (below 2 ** 32 - 1) are enumerated first, ahead of insertion order. Every
// canonical decimal integer (`0`, or digits without a leading zero) is rejected at any length;
// `01` is not one and keeps its insertion order.
const INTEGER_LIKE = /^(0|[1-9]\d*)$/;

/**
 * Child command names and aliases are matched against a single argv token: one
 * without whitespace that does not start with `-`, which would make it a flag.
 * Flag spellings follow the same rule, since the parser adds their dashes.
 */
export function isBareToken(token: string): boolean {
	return token !== "" && !/[ \t\n\r\v\f]/.test(token) && !token.startsWith("-");
}

// Empty spellings register flags no argv token can address; "no-" spellings
// collide with boolean negation (the parser inverts every `--no-` rawName).
function assertUsableSpelling(spelling: string, kind: "canonical" | "short" | "alias"): void {
	if (spelling === "") {
		throw new CrustError("DEFINITION", `Flag ${kind} spellings must be non-empty`, {
			subject: "flag",
			name: spelling,
			reason: "empty-spelling",
		});
	}
	// Records list integer-like keys first, so help and snapshots would reorder the flag.
	if (kind === "canonical" && INTEGER_LIKE.test(spelling)) {
		throw new CrustError(
			"DEFINITION",
			`Flag name "${spelling}" must not be integer-like; JavaScript reorders such keys`,
			{ subject: "flag", name: spelling, reason: "integer-like-name" },
		);
	}
	if (kind !== "short" && spelling.startsWith("no-")) {
		throw new CrustError(
			"DEFINITION",
			`Flag ${kind} "${spelling}" must not start with "no-"; the prefix is reserved for boolean negation`,
			{ subject: "flag", name: spelling, reason: "reserved-no-prefix" },
		);
	}
	// A `__proto__` key never becomes an own property of the plain records the
	// parser and snapshots iterate — it swaps their prototype instead.
	if (spelling === "__proto__") {
		throw new CrustError("DEFINITION", `Flag ${kind} "__proto__" is a reserved spelling`, {
			subject: "flag",
			name: spelling,
			reason: "reserved-spelling",
		});
	}
	// `--a=b` splits at `=`, so a long spelling containing it can never be matched.
	if (!isBareToken(spelling) || (kind !== "short" && spelling.includes("="))) {
		throw new CrustError(
			"DEFINITION",
			`Flag ${kind} "${spelling}" must not contain whitespace${kind === "short" ? "" : ' or "="'} or start with "-"`,
			{ subject: "flag", name: spelling, reason: "invalid-spelling" },
		);
	}
}

/**
 * All canonical, short, and alias spellings carried by a flag definition. An exclusive group's
 * are its name, which no argv token spells but which shares the namespace, and its members'.
 */
export function flagSpellings(name: string | undefined, def: FlagDef): Array<string> {
	return [
		...(name === undefined ? [] : [name]),
		...(def.short === undefined ? [] : [def.short]),
		...(def.aliases ?? []),
		...Object.entries(def.flags ?? {}).flatMap(([member, memberDef]) =>
			flagSpellings(member, memberDef),
		),
	];
}

/**
 * One spelling of an effective flag. Entries are immutable and `def` is the
 * same object as `node.effectiveFlags[canonicalName]`, so node clones may
 * share entries and only copy the Map container. Writers (`registerFlag`)
 * always create fresh entries; never mutate one in place.
 */
export interface FlagSpelling {
	readonly canonicalName: string;
	readonly def: FlagDef;
	readonly kind: "canonical" | "short" | "alias";
	readonly negatable: boolean;
	/** The exclusive group a member spelling belongs to; `canonicalName` and `def` are the member's. */
	readonly group?: string;
}

/** Whether a flag accepts generated `--no-` spellings: a boolean with `default: true` or `negatable: true`. */
export function isFlagNegatable(def: FlagDef): boolean {
	return def.type === "boolean" && (def.default === true || def.negatable === true);
}

/** Whether a flag reads a value; a boolean or a count is complete by its spelling. */
export function flagTakesValue(def: FlagDef): boolean {
	return def.type !== "boolean" && def.type !== "count";
}

const preparedFlagEntries = /* @__PURE__ */ new WeakMap<
	FlagsDef,
	ReadonlyArray<readonly [string, FlagDef]>
>();

type FlagCheckKey = "deprecated" | "required" | "requires" | "env" | "delimiter" | "schema";

/** Keep the entries of a prepared command's flags, which Core built and froze, for {@link flagEntries}. */
export function rememberFlagEntries(flags: FlagsDef): void {
	const entries = Object.freeze(Object.entries(flags));
	preparedFlagEntries.set(flags, entries);
	let deprecated = false;
	let required = false;
	let requires = false;
	let env = false;
	let delimiter = false;
	let schema = false;
	for (const [, def] of entries) {
		if (def.deprecated !== undefined) {
			deprecated = true;
		}
		if (def.required === true) {
			required = true;
		}
		if (def.requires !== undefined) {
			requires = true;
		}
		if (def.env !== undefined) {
			env = true;
		}
		if (def.delimiter !== undefined) {
			delimiter = true;
		}
		if (def.schema !== undefined) {
			schema = true;
		}
		if (def.flags) {
			for (const member of Object.values(def.flags)) {
				if (member.deprecated !== undefined) {
					deprecated = true;
				}
				if (member.env !== undefined) {
					env = true;
				}
			}
		}
	}
	preparedFlagChecks.set(flags, {
		deprecated,
		required,
		requires,
		env,
		delimiter,
		schema,
	});
}

/** Which declarations of a prepared command's flags each run checks: a plain command skips the walks. */
const preparedFlagChecks = /* @__PURE__ */ new WeakMap<
	FlagsDef,
	Readonly<Record<FlagCheckKey, boolean>>
>();

/** Whether a flag of `flags`, or a group's member for `deprecated`/`env`, may declare `key`: always for a record Core did not prepare. */
export function flagsMayDeclare(flags: FlagsDef, key: FlagCheckKey): boolean {
	return preparedFlagChecks.get(flags)?.[key] ?? true;
}

/**
 * `Object.entries(flags)`, read once for a prepared command's flags: each invocation walks them
 * several times. Any other record is a caller's, which may change or compute its entries, so it
 * is read each time.
 */
export function flagEntries(flags: FlagsDef): ReadonlyArray<readonly [string, FlagDef]> {
	return preparedFlagEntries.get(flags) ?? Object.entries(flags);
}

/**
 * Read the `[name, def]` entries of a `.flags()` call: exactly one plain-object
 * record keyed by canonical name. Only own enumerable string keys count.
 */
export function flagRecordEntries(
	record: FlagsInput,
): ReadonlyArray<readonly [name: string, def: FlagDef]> {
	// A `Record`-typed literal can hold `{ __proto__: def }`, which sets the prototype instead of adding a key.
	if (typeof __CRUST_BUILT__ === "undefined") {
		const proto: unknown = Object.getPrototypeOf(record);
		if (proto !== Object.prototype && proto !== null) {
			throw new CrustError(
				"DEFINITION",
				".flags() expects a plain object record; a `__proto__` key sets its prototype instead of naming a flag",
				{ subject: "flag", reason: "invalid-flags" },
			);
		}
	}
	const entries: Array<readonly [name: string, def: FlagDef]> = [];
	for (const [name, def] of Object.entries(record)) {
		if (def !== undefined) {
			entries.push([name, def]);
		} else if (typeof __CRUST_BUILT__ === "undefined") {
			// An optional key can hold `undefined` at run time; a definition must not.
			throw new CrustError("DEFINITION", `Flag "${name}" is undefined; omit the key instead`, {
				subject: "flag",
				name,
				reason: "invalid-flags",
			});
		}
	}
	return entries;
}

/** Convert flag entries to the runtime flag record, rejecting spelling collisions. */
export function toFlagsRecord(
	entries: ReadonlyArray<readonly [name: string, def: FlagDef]>,
	initial: Readonly<FlagsDef> = {},
): FlagsDef {
	const flags: FlagsDef = { ...initial };
	for (const [name, flag] of entries) {
		flags[name] = normalizeFlag(name, flag);
	}
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkSpellingCollisions(entries, initial);
	}
	return flags;
}

function checkSpellingCollisions(
	entries: ReadonlyArray<readonly [name: string, def: FlagDef]>,
	initial: Readonly<FlagsDef>,
): void {
	const seen = new Set(Object.entries(initial).flatMap(([name, def]) => flagSpellings(name, def)));
	for (const [name, flag] of entries) {
		for (const spelling of flagSpellings(name, flag)) {
			if (seen.has(spelling)) {
				throw new CrustError("DEFINITION", `Flag "${name}" collides with an existing flag`, {
					subject: "flag",
					name,
					reason: "flag-collision",
				});
			}
			seen.add(spelling);
		}
	}
}

/** The collections {@link ownDefinition} copies, so a caller's later change to them cannot reach the definition. */
interface OwnedCollections {
	aliases?: ReadonlyArray<string>;
	choices?: ReadonlyArray<string>;
	env?: ReadonlyArray<string>;
	requires?: ReadonlyArray<string>;
	flags?: Readonly<Record<string, FlagDef>>;
	default?: ReadonlyArray<unknown>;
}

/** Copy only definition-owned collections, not JSON/URL/schema payloads. */
export function ownDefinition<const D extends FlagDef>(def: D): D {
	// Spread first, as the copies replace what it read: each getter is read in the same order.
	const own = { ...def };
	const copies: OwnedCollections = {};
	if ("aliases" in def && def.aliases) {
		copies.aliases = Object.freeze([...def.aliases]);
	}
	if (def.choices) {
		copies.choices = Object.freeze([...def.choices]);
	}
	if ("env" in def && typeof def.env === "object") {
		copies.env = Object.freeze([...def.env]);
	}
	if ("requires" in def && def.requires) {
		copies.requires = Object.freeze([...def.requires]);
	}
	if ("flags" in def && def.flags) {
		copies.flags = Object.freeze(
			Object.fromEntries(
				Object.entries(def.flags).map(([name, member]) => [name, ownDefinition(member)]),
			),
		);
	}
	if ("multiple" in def && def.multiple && Array.isArray(def.default)) {
		copies.default = Object.freeze([...(def.default as ReadonlyArray<unknown>)]);
	}
	return Object.freeze({ ...own, ...copies });
}

// `name` is undefined for a name-less `defineFlag(def)`; attachment re-normalizes under its key.
export function normalizeFlag<const D extends FlagDef>(name: string | undefined, def: D): D {
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkFlagStrings(name, def);
	}
	return ownDefinition(def);
}

function checkFlagStrings(name: string | undefined, def: FlagDef): void {
	const label = name === undefined ? "Flag" : `Flag "${name}"`;
	const named = name === undefined ? {} : { name };
	if (name !== undefined) {
		assertUsableSpelling(name, "canonical");
	}
	for (const [member, memberDef] of Object.entries(def.flags ?? {})) {
		checkFlagStrings(member, memberDef);
	}
	if (def.short !== undefined) {
		assertUsableSpelling(def.short, "short");
	}
	for (const alias of def.aliases ?? []) {
		assertUsableSpelling(alias, "alias");
	}
	const spellings = flagSpellings(name, def);
	if (new Set(spellings).size !== spellings.length) {
		throw new CrustError("DEFINITION", `${label} repeats one of its own spellings`, {
			subject: "flag",
			...named,
			reason: "flag-collision",
		});
	}
	// One code point: an astral short is two UTF-16 units.
	if (def.short !== undefined && !/^.$/su.test(def.short)) {
		throw new CrustError("DEFINITION", `${label} short "${def.short}" must be one character`, {
			subject: "flag",
			...named,
			reason: "invalid-short",
		});
	}
	if ([def.env ?? []].flat().some((variable) => variable === "")) {
		throw new CrustError("DEFINITION", `${label} env variable name must be non-empty`, {
			subject: "flag",
			...named,
			reason: "empty-env",
		});
	}
	checkDelimiter(def, label, { subject: "flag", ...named });
}

/** A `delimiter` must split: an empty one would cut the text into its characters. */
export function checkDelimiter(
	def: FlagDef,
	label: string,
	details: DefinitionErrorDetails = {},
): void {
	if (def.delimiter === "") {
		throw new CrustError("DEFINITION", `${label} delimiter must be non-empty`, {
			...details,
			reason: "empty-delimiter",
		});
	}
}

export function normalizeArg<const D extends ArgDef>(def: D): D {
	if (typeof __CRUST_BUILT__ === "undefined" && def.name === "") {
		throw new CrustError("DEFINITION", "Argument names must be non-empty", {
			subject: "argument",
			name: def.name,
			reason: "empty-name",
		});
	}
	// Not ownDefinition: it reads flag fields, which an argument's package-owned keys may share.
	const own = { ...def };
	const copies: Pick<OwnedCollections, "choices"> = {};
	if (def.choices) {
		copies.choices = Object.freeze([...def.choices]);
	}
	return Object.freeze({ ...own, ...copies });
}
