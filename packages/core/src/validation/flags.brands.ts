import type { DefiningOf } from "../api/context.ts";
import type { ExclusiveMemberDef, FlagDef, FlagsDef, NoKeys } from "../types.ts";
import type {
	IsClosedName,
	IsUnion,
	KeysOfAnyBranch,
	LocalValueBrand,
	UnknownKeysBrand,
} from "./shared.ts";

// ────────────────────────────────────────────────────────────────────────────
// Compile-time validation
// ────────────────────────────────────────────────────────────────────────────

// Distributive over C: a union of Contexts must yield the union of their owned flags, not
// a single inference over the whole union (which collapses to {} when one member owns none).
export type ContextOwnedFlags<C> = C extends unknown
	? DefiningOf<C> extends { readonly _ownedFlags?: infer OF extends FlagsDef }
		? OF
		: NoKeys
	: never;

/**
 * Declared flags carried by an Extension's `_flagDefs` phantom. Widened Extensions and
 * unions of Extensions (whose flags may be absent) opt out.
 */
export type ExtensionFlagDefsOf<E> = [E] extends [never]
	? NoKeys
	: EachExtensionFlags<E> extends infer F extends FlagsDef
		? IsUnion<F> extends true
			? FlagsDef
			: F
		: never;

// Distributed, not inferred from the union: inference would reduce `{} | { out: … }` to `{}`.
type EachExtensionFlags<E> = E extends unknown
	? DefiningOf<E> extends { readonly _flagDefs?: infer F extends FlagsDef }
		? F
		: FlagsDef
	: never;

// `recursive: false` flags stay on the root; a possibly-recursive or dynamic record stays open.
export type RecursiveOwnFlags<F> = keyof F extends never
	? NoKeys
	: string extends keyof F
		? FlagsDef
		: "recursive" extends KeysOfAnyBranch<F[keyof F]>
			? true extends {
					[K in keyof F]: F[K] extends { recursive: infer R }
						? boolean extends R
							? true
							: false
						: false;
				}[keyof F]
				? FlagsDef
				: {
						[K in keyof F as F[K] extends { readonly recursive: false } ? never : K]: F[K];
					}
			: F;

// Cached non-generic key union so PlainRecord doesn't distribute keyof over FlagDef on every call.
type FlagDefKeys = KeysOfAnyBranch<FlagDef>;

/**
 * Errors-only validation for a flag record (`.flags({ out: { type: "string" } })`):
 * `unknown` when valid; otherwise each offending key carries its brands, so the diagnostic
 * lands on that flag's object literal. Names, spellings and collisions are checked when the
 * CLI runs from source and by `crust build`, not here.
 */
export type FlagRecordErrors<F, Def = FlagDef> = [PlainRecord<F, Def>] extends [true]
	? unknown
	: // Each branch of a conditional record is checked on its own; a valid branch's `unknown`
		// would absorb an invalid sibling's errors in a union, so the branches intersect.
		BranchRecordErrors<F, Def> extends (errors: infer E) => void
		? E
		: never;

// A record with literal string keys, no undefined definition, only known fields and none of
// those that have a check of their own has nothing for the per-flag brands to reject, so one pass
// over the union of its definitions' keys replaces them. Per branch: one irregular branch takes
// the full check, as does any index signature, whose value type can hide a named key's own.
type KnownDefKeys<Def> = [Def] extends [FlagDef]
	? [FlagDef] extends [Def]
		? FlagDefKeys
		: KeysOfAnyBranch<Def>
	: KeysOfAnyBranch<Def>;

type PlainRecord<F, Def> = F extends unknown
	? [keyof F] extends [string]
		? IsClosedName<keyof F & string> extends true
			? [F[keyof F]] extends [object]
				? KeysOfAnyBranch<F[keyof F]> extends infer K
					? [K] extends [KnownDefKeys<Def>]
						? [K & CheckedFlagKeys] extends [never]
							? // `choices` has one check, against `default`; without both there is nothing to fail.
								["choices" | "default"] extends [K]
								? false
								: true
							: false
						: false
					: never
				: false
			: false
		: false
	: never;

// Tested against the definitions' own keys, not removed from the known ones: an augmented
// `FlagExtras` index signature would put them back.
type CheckedFlagKeys = "parse" | "schema" | "requires" | "flags";

type BranchRecordErrors<F, Def> = F extends unknown
	? (errors: RecordErrors<PresentRecord<F>, Def>) => void
	: never;

// Absent placeholders are dropped; real optional and required undefined definitions
// remain in the record so the undefined check still applies to them.
type PresentRecord<F> = false extends StrictNulls
	? F
	: undefined extends F[keyof F]
		? {
				[
					K in keyof F as [Exclude<F[K], undefined>] extends [never]
						? NoKeys extends Pick<F, K>
							? never
							: K
						: K
				]: F[K];
			}
		: F;

type RecordErrors<F, Def> = DropEmpty<{
	[K in keyof F as KnownFlagKey<K>]: K extends string
		? UndefinedFlagBrand<F, K> &
				UnknownKeysBrand<F[K], Def> &
				FlagValueBrand<F[K]> &
				RequiresBrand<F, F[K]> &
				MemberErrors<F[K]>
		: K extends number
			? // `keyof` keeps the number, so the flag would have no string key (`keyof F & string`).
				{ readonly FIX_NUMBER_KEY: "Flag names must be string keys; quote a numeric name" }
			: { readonly FIX_SYMBOL_KEY: "Flag names must be string keys; .flags() ignores symbol keys" };
}>;

// Only index signatures are dropped; number and symbol keys stay so they can be rejected.
type KnownFlagKey<K> = string extends K ? never : number extends K ? never : K;

// `requires` names flags of the same record; an open name proves nothing either way.
type RequiresBrand<F, D> = D extends { readonly requires: ReadonlyArray<infer R extends string> }
	? string extends R
		? unknown
		: [Exclude<R, keyof F>] extends [never]
			? unknown
			: {
					readonly FIX_REQUIRES: `requires names "${Exclude<R, keyof F>}", which is not a flag of this record`;
				}
	: unknown;

// An exclusive group's members are checked as a record of their own, under its `flags`.
type MemberErrors<D> = D extends { readonly type: "exclusive"; readonly flags: infer M }
	? unknown extends RecordErrors<M, ExclusiveMemberDef>
		? unknown
		: { readonly flags: RecordErrors<M, ExclusiveMemberDef> }
	: unknown;

// Only these fields can make one flag's values invalid; most flags skip the check.
type FlagValueBrand<D> = KeysOfAnyBranch<D> & ("choices" | "parse" | "schema") extends never
	? unknown
	: LocalValueBrand<D>;

// An `undefined` definition is no flag; only an optional key may be absent.
// Without strictNullChecks every type admits `undefined`, so the check cannot tell.
type StrictNulls = null extends string ? false : true;

type UndefinedFlagBrand<F, K extends keyof F> = false extends StrictNulls
	? unknown
	: undefined extends F[K]
		? 0 extends 1 & F[K]
			? unknown
			: NoKeys extends Pick<F, K>
				? unknown
				: {
						readonly FIX_UNDEFINED_FLAG: "Flag definitions must not be undefined; make a flag conditional with { ...(cond ? { name: def } : {}) }";
					}
		: unknown;

/**
 * `.flags()` input. TypeScript adds `missing?: undefined` to each branch of a conditional
 * record; accepting it keeps inference from falling back to an open record.
 */
export type FlagsInput<D = FlagDef> = { readonly [name: string]: D | undefined };

/** Drops the `missing?: undefined` keys of a conditional record's branches. */
export type DefinedFlags<F, D = FlagsDef> = Extract<DefinedRecord<F>, D>;

type DefinedRecord<F> = false extends StrictNulls
	? F
	: F extends unknown
		? undefined extends F[keyof F]
			? {
					[K in keyof F as [Exclude<F[K], undefined>] extends [never] ? never : K]: Exclude<
						F[K],
						undefined
					>;
				}
			: F
		: never;

// `unknown` when nothing is wrong: an empty `{}` left in `F & Errors` makes every call relate
// its record to the intersection, which measurably slows checking.
type DropEmpty<M> = NonEmpty<{ [K in keyof M as unknown extends M[K] ? never : K]: M[K] }>;
type NonEmpty<M> = keyof M extends never ? unknown : M;
