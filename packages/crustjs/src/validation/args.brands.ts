import type { InferInput, StandardSchema } from "@crustjs/utils/schema";

import type { ArgDef, ArgsDef, RequiredArgNames, VariadicMode } from "../types.ts";
import type {
	CollisionBrand,
	DefName,
	HasClosedNames,
	IsClosedName,
	IsStaticTuple,
	KeysOfAnyBranch,
	LocalValueBrand,
	UnknownKeysBrand,
} from "./shared.ts";

type ArgNames<A extends ReadonlyArray<object>> = DefName<A[number]>;

type DuplicateArgBrand<A, Existing extends string> = CollisionBrand<
	DefName<A>,
	Existing,
	"FIX_DUPLICATE_ARG",
	"Argument name ",
	" is already defined"
>;

type ArgChecks<A, Existing extends string> = A &
	DuplicateArgBrand<A, Existing> &
	LocalValueBrand<A> &
	UnknownKeysBrand<A, ArgDef>;

type VariadicPositionError = {
	readonly FIX_VARIADIC_POSITION: 'Only the last argument, or the one before a final "afterDoubleDash" argument, can be variadic';
};

type LastPositionError = {
	readonly FIX_LAST_ARGUMENT_POSITION: 'Only the last argument can be variadic "afterDoubleDash" or "passthrough"';
};

type RequiredAfterOptionalError = {
	readonly FIX_REQUIRED_AFTER_OPTIONAL: "A required argument cannot follow an optional one";
};

/**
 * `true` when argv must supply the argument: `required` without a default, or a
 * schema that rejects absence. Only undelimited variadics always receive an array. An `unknown`
 * input (`z.coerce.number()`) says nothing about absence, so it opts out like a union does.
 */
type IsRequiredArg<D> = D extends { schema: infer S extends StandardSchema }
	? D extends { variadic: true | "passthrough" }
		? false
		: unknown extends InferInput<S>
			? boolean
			: undefined extends InferInput<S>
				? false
				: true
	: RequiredArgNames<[D & object]> extends never
		? false
		: true;

/** Only a definitely optional argument opens the gap; a conditional one opts out. */
type IsOptionalArg<D> = [IsRequiredArg<D>] extends [false] ? true : false;

type HasOptionalArg<A extends ReadonlyArray<unknown>> = true extends {
	[I in keyof A]: IsOptionalArg<A[I]>;
}[number]
	? true
	: false;

/**
 * An argument after an optional one could never be given without it, so it cannot be
 * required. An `"afterDoubleDash"` argument follows `--`, apart from the others.
 */
type OrderBrand<Head, AfterOptional extends boolean> = AfterOptional extends true
	? [IsRequiredArg<Head>] extends [true]
		? Head extends { variadic: "afterDoubleDash" }
			? unknown
			: RequiredAfterOptionalError
		: unknown
	: unknown;

/** A variadic may precede only a final `"afterDoubleDash"` argument, whose words follow `--`. */
type HeadPositionBrand<Head, Tail extends ReadonlyArray<unknown>> = Head extends { variadic: true }
	? Tail extends readonly [{ variadic: "afterDoubleDash" }]
		? unknown
		: VariadicPositionError
	: Head extends { variadic: VariadicMode }
		? LastPositionError
		: unknown;

/**
 * Per-arg validation tuple type. Resolves to `A` when the constraints are
 * satisfied: only the last arg is variadic (or a plain variadic directly before a
 * final `"afterDoubleDash"` arg), an `"afterDoubleDash"` or `"passthrough"` arg is
 * last, no required arg follows an optional one, names are unique, custom parsers
 * are synchronous, and literal defaults are within `choices`. Invalid definitions
 * receive a branded property. These rules have no runtime check.
 *
 * Generalized to work with any ordered tuple of object-typed definitions.
 * Uses `readonly object[]` to avoid TypeScript's weak type detection
 * (all-optional constraint rejection).
 *
 * ```
 * Property 'FIX_VARIADIC_POSITION' is missing in type '{ name: "files"; ... variadic: true }'
 *   but required in type '{ readonly FIX_VARIADIC_POSITION: "Only the last argument, …" }'.
 * ```
 */
export type ValidateArgs<
	A extends ReadonlyArray<object>,
	Existing extends string = never,
	AfterOptional extends boolean = false,
> = A extends readonly [infer Head, ...infer Tail extends ReadonlyArray<object>]
	? Tail extends readonly [unknown, ...Array<unknown>]
		? readonly [
				ArgChecks<Head, Existing> & OrderBrand<Head, AfterOptional> & HeadPositionBrand<Head, Tail>,
				...ValidateArgs<
					Tail,
					Existing | DefName<Head>,
					AfterOptional extends true ? true : IsOptionalArg<Head>
				>,
			]
		: readonly [ArgChecks<Head, Existing> & OrderBrand<Head, AfterOptional>]
	: { [I in keyof A]: ArgChecks<A[I], Existing> };

type BrandPosition<A extends ReadonlyArray<object>, Error> = {
	[I in keyof A]: A[I] & Error;
};

export type AppendArgsChecks<A extends ArgsDef, NewA extends ArgsDef> = A extends readonly [
	...Array<unknown>,
	infer Last,
]
	? Last extends { variadic: true }
		? NewA extends readonly [{ variadic: "afterDoubleDash" }]
			? ValidateArgs<NewA, ArgNames<A>, HasOptionalArg<A>>
			: BrandPosition<ValidateArgs<NewA, ArgNames<A>, HasOptionalArg<A>>, VariadicPositionError>
		: Last extends { variadic: VariadicMode }
			? BrandPosition<ValidateArgs<NewA, ArgNames<A>, HasOptionalArg<A>>, LastPositionError>
			: ValidateArgs<NewA, ArgNames<A>, HasOptionalArg<A>>
	: ValidateArgs<NewA>;

/** Errors-only view of {@link AppendArgsChecks}: `unknown` when no element carries a `FIX_*` brand. */
export type AppendArgsErrors<A extends ArgsDef, NewA extends ArgsDef> = [
	IsPlainAppend<A, NewA>,
] extends [true]
	? unknown
	: // A valid branch's `unknown` would absorb an invalid sibling's errors in a union, so the branches intersect.
		BranchArgsErrors<A, NewA> extends (errors: infer E) => void
		? E
		: never;

type ArgDefKeys = KeysOfAnyBranch<ArgDef>;

// `true` when `ValidateArgs` would brand none of the new arguments. Each name must be closed
// (a literal or a union such as `"dest" | "output"`) and disjoint from earlier names. Leave
// variadic positions and uncertain requiredness (a default beside `required`, a `required`
// that is not exactly `true`) to `ValidateArgs`. Check `true` both ways: without strictNullChecks,
// `undefined` extends `true`. A check added to `ValidateArgs` needs its field excluded here.
type IsPlainTuple<
	T extends ReadonlyArray<ArgDef>,
	Seen extends string = never,
	AfterOpt extends boolean = false,
> = T extends readonly [infer H extends ArgDef, ...infer R extends ReadonlyArray<ArgDef>]
	? KeysOfAnyBranch<H> extends infer K
		? [K] extends [ArgDefKeys]
			? [K & ("schema" | "parse" | "variadic")] extends [never]
				? ["choices" | "default"] extends [K]
					? false
					: ["required" | "default"] extends [K]
						? false
						: [H["name"] & Seen] extends [never]
							? IsClosedName<H["name"]> extends true
								? "required" extends K
									? [H] extends [{ readonly required: true }]
										? AfterOpt extends true
											? false
											: true extends H["required"]
												? IsPlainTuple<R, Seen | H["name"]>
												: false
										: false
									: IsPlainTuple<R, Seen | H["name"], true>
								: false
							: false
				: false
			: false
		: never
	: T extends readonly []
		? true
		: false;

// One argument appended to none, with only known fields and none of those that have a check of
// their own, has no name to collide with and no position to break, whatever its `variadic`, so
// `ValidateArgs` would find nothing. The checked fields are tested against the definition's own
// keys, not removed from the known ones: an augmented `ArgExtras` index signature would put them
// back. `choices` has one check, against `default`.
type IsPlainFirstArg<D> =
	KeysOfAnyBranch<D> extends infer K
		? [K] extends [ArgDefKeys]
			? [K & ("schema" | "parse")] extends [never]
				? ["choices" | "default"] extends [K]
					? false
					: true
				: false
			: false
		: never;

// The prefix was already checked. For a fixed, unconditional tuple, only its last position,
// names and optionality matter. Check for an optional gap only if a new argument mentions
// `required`: `IsPlainTuple` sends schemas to the full check.
type IsPlainAppend<A extends ArgsDef, NewA extends ArgsDef> = [A] extends [readonly []]
	? NewA extends readonly [infer D]
		? IsPlainFirstArg<D>
		: IsPlainTuple<NewA>
	: IsStaticTuple<A> extends true
		? A extends readonly [...Array<unknown>, infer Last]
			? "variadic" extends KeysOfAnyBranch<Last>
				? false
				: IsPlainTuple<
						NewA,
						ArgNames<A>,
						"required" extends KeysOfAnyBranch<NewA[number]> ? HasOptionalArg<A> : false
					>
			: false
		: false;

type BranchArgsErrors<A extends ArgsDef, NewA extends ArgsDef> = NewA extends unknown
	? (errors: OneArgsErrors<A, NewA>) => void
	: never;

type OneArgsErrors<A extends ArgsDef, NewA extends ArgsDef> =
	AppendArgsChecks<A, NewA> extends infer C extends ReadonlyArray<unknown>
		? [{ [I in keyof C]: keyof C[I] & `FIX_${string}` }[number]] extends [never]
			? unknown
			: C
		: never;

/** Conditional collections and uncertain canonical identities cannot promise every alternative output key. */
export type AttachedArgs<A extends ArgsDef> = HasClosedNames<A> extends true ? A : ArgsDef;
