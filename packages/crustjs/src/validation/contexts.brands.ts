import type {
	ContextValue,
	ContextDepsOf,
	AnyContextInstance,
	DefiningOf,
	ContextMap,
	ContextsOutput,
} from "../api/context.ts";
import type { CommandDefinitionData } from "../command/crust.ts";
import type { NoKeys } from "../types.ts";
import type { CollisionBrand, DefName, IsAny } from "./shared.ts";

/** Canonical names claimed by more than one instance in the same `.provide()` call. */
type DuplicateContextNames<
	Cs extends ReadonlyArray<AnyContextInstance>,
	Seen extends string = never,
	Dups extends string = never,
> = Cs extends readonly [infer Head, ...infer Tail extends ReadonlyArray<AnyContextInstance>]
	? DuplicateContextNames<Tail, Seen | DefName<Head>, Dups | (DefName<Head> & Seen)>
	: Dups;

type DuplicateContextBrand<C, Existing extends string> = CollisionBrand<
	DefName<C>,
	Existing,
	"FIX_DUPLICATE_CONTEXT",
	"Context ",
	" is already provided on this command path"
>;

/**
 * Brand instances whose name is already provided on this builder chain or
 * repeated within the same `.provide()` call. The accumulated Context value
 * map doubles as the name registry (its keys are the provided names), so no
 * separate accumulator is needed. Wrappers generic over the builder type
 * use `any`, which opts out via the
 * `string extends keyof Ctx` guard instead of deferring. Widened names opt
 * out via `DefName`; a parent-provided Context is not in the definition's
 * `Ctx` and therefore cannot be checked at this call site.
 */
export type ValidateContextNames<
	Ctx extends ContextMap,
	Cs extends ReadonlyArray<AnyContextInstance>,
	// Hoisted invariants — computed once per call, not per element.
	Existing extends string = string extends keyof Ctx ? never : keyof Ctx & string,
	Dups extends string = DuplicateContextNames<Cs>,
> = {
	[I in keyof Cs]: Cs[I] & DuplicateContextBrand<Cs[I], Existing | Dups>;
};

type InstanceNames<
	P extends ReadonlyArray<unknown>,
	Acc extends string = never,
> = P extends readonly [infer H, ...infer T extends ReadonlyArray<unknown>]
	? InstanceNames<T, Acc | DefName<H>>
	: Acc;

/** Statically known names of an Extension's provided Contexts; widened Extensions opt out. */
type ExtensionProvidedNames<E> =
	DefiningOf<E> extends {
		readonly provide?: infer P extends ReadonlyArray<unknown>;
	}
		? InstanceNames<P>
		: never;

type ExtensionContextBrand<E, Existing extends string> = CollisionBrand<
	ExtensionProvidedNames<E>,
	Existing,
	"FIX_DUPLICATE_CONTEXT",
	"Extension-provided Context ",
	" is already provided on this command path"
>;

type ValidateExtensionProvidesWorker<
	Es extends ReadonlyArray<unknown>,
	Existing extends string,
	// Accumulating in tail position lets one `.extend()` take 45+ Extensions without TS2589.
	Acc extends ReadonlyArray<unknown> = readonly [],
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<unknown>]
	? ValidateExtensionProvidesWorker<
			T,
			Existing | ExtensionProvidedNames<H>,
			readonly [...Acc, H & ExtensionContextBrand<H, Existing>]
		>
	: Acc extends readonly []
		? Es
		: readonly [...Acc, ...Es];

/**
 * Brand Extensions whose provided Context names replace one already on the
 * command path (or one provided by an earlier Extension in the same call).
 * The resolver is last-write-wins, so a silent replacement would hand actions
 * bound before `.extend()` a value of a different static type.
 */
export type ValidateExtensionProvides<
	Es extends ReadonlyArray<unknown>,
	Ctx extends ContextMap,
> = ValidateExtensionProvidesWorker<Es, string extends keyof Ctx ? never : keyof Ctx & string>;

// Widened instances (Deps = any, or a string-indexed Deps map) opt out to
// runtime availability. Opaque values still use the declared dependency brands.
type ProvidedDepsOf<C> =
	IsAny<C> extends true
		? NoKeys
		: IsAny<ContextDepsOf<C>> extends true
			? NoKeys
			: string extends keyof ContextDepsOf<C>
				? NoKeys
				: ContextDepsOf<C>;

type MissingDependencyBrand<C, Known extends string> =
	Exclude<keyof ProvidedDepsOf<C> & string, Known> extends infer Missing extends string
		? [Missing] extends [never]
			? unknown
			: {
					readonly FIX_MISSING_DEPENDENCY: `Context "${DefName<C>}" uses Context "${Missing}" which is not provided on this command path`;
				}
		: never;

// A same-name provider must also deliver the value type the consumer's
// declared factory promises; name-only matching would compile-cleanly mistype
// `ctx.<name>`. Explicit `any` opts out of TypeScript guarantees; there is no
// runtime reflection of erased callback values. Known-name unknown values retain
// normal assignability; an unknown value under an open index signature remains
// unproven. Inspect each possible provider record before common keys can hide a replacement.
type MismatchedDependencyNames<Deps, KnownValues> = keyof Deps extends never
	? never
	: KnownValues extends unknown
		? {
				[K in keyof Deps & keyof KnownValues & string]: IsAny<KnownValues[K]> extends true
					? never
					: IsAny<Deps[K]> extends true
						? never
						: [unknown, string] extends [KnownValues[K], keyof KnownValues]
							? never
							: KnownValues[K] extends Deps[K]
								? never
								: K;
			}[keyof Deps & keyof KnownValues & string]
		: never;

type MismatchedDependencyBrand<C, KnownValues> =
	MismatchedDependencyNames<ProvidedDepsOf<C>, KnownValues> extends infer Mismatched extends string
		? [Mismatched] extends [never]
			? unknown
			: {
					readonly FIX_DEPENDENCY_TYPE: `Context "${DefName<C>}" uses Context "${Mismatched}" whose provided value does not satisfy the declared dependency type`;
				}
		: never;

/** Brand provided instances whose transitive dependency closure is unsatisfied. */
export type ValidateContextDeps<
	Ctx extends ContextMap,
	Cs extends ReadonlyArray<AnyContextInstance>,
	Known extends string = (keyof Ctx & string) | DefName<Cs[number]>,
	KnownValues extends ContextMap = Ctx & ContextsOutput<Cs>,
> = {
	[I in keyof Cs]: Cs[I] &
		MissingDependencyBrand<Cs[I], Known> &
		MismatchedDependencyBrand<Cs[I], KnownValues>;
};

/** Dependency closure carried by command definitions and Extensions. */
type DeclaredDepsOfMember<T> =
	IsAny<T> extends true
		? Record<string, ContextValue>
		: CommandDefinitionData<DefiningOf<T>> extends {
					readonly _deps?: infer D extends ContextMap;
			  }
			? IsAny<D> extends true
				? Record<string, ContextValue>
				: D
			: NoKeys;

// Infer each branch before intersecting: an empty dependency map otherwise
// absorbs a demanding branch when TypeScript infers the maps together.
export type DeclaredDepsOf<T> = (
	T extends unknown ? (deps: DeclaredDepsOfMember<T>) => void : never
) extends (deps: infer Deps extends ContextMap) => void
	? Deps
	: NoKeys;

/**
 * Missing-dependency brand shared by `ValidateDeclaredDeps` and inline `.command()`. "Needed",
 * not "used": the named command may be a group forwarding a descendant's demand.
 */
export type MissingDeclaredDependencyBrand<
	T,
	Known extends string,
> = string extends keyof DeclaredDepsOf<T>
	? unknown
	: Exclude<keyof DeclaredDepsOf<T> & string, Known> extends infer Missing extends string
		? [Missing] extends [never]
			? unknown
			: {
					readonly FIX_MISSING_DEPENDENCY: `Context "${Missing}"${[DefName<T>] extends [never]
						? ""
						: ` needed by "${DefName<T>}"`} is not provided: .provide() it on an ancestor, or .extend() the Extension that provides it`;
				}
		: never;

/**
 * Brand sealed units whose declared dependencies are absent at a composition site. A recipe
 * passes `Known = string`: it forwards what it lacks to its own definition's demands.
 */
export type ValidateDeclaredDeps<
	Ctx extends ContextMap,
	Items extends ReadonlyArray<unknown>,
	Known extends string = keyof Ctx & string,
> = {
	[I in keyof Items]: Items[I] &
		MissingDeclaredDependencyBrand<Items[I], Known> &
		DeclaredDependencyValuesBrand<DeclaredDepsOf<Items[I]>, Ctx>;
};

/** Callback values stay TypeScript-owned, including at dynamic composition. */
export type DeclaredDependencyValuesBrand<Deps, Values> =
	MismatchedDependencyNames<Deps, Values> extends infer Names extends string
		? [Names] extends [never]
			? unknown
			: {
					readonly FIX_DEPENDENCY_TYPE: `Provided Context "${Names}" does not satisfy its declared value type`;
				}
		: never;

/** Structural provider copies retain their defining name. */
export type KnownContextInstances<Cs extends ReadonlyArray<AnyContextInstance>> = {
	[I in keyof Cs]: Cs[I] & Pick<DefiningOf<Cs[I]>, "name">;
};
