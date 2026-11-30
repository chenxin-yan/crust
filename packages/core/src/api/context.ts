import { CrustError } from "../errors.ts";
import { flagRecordEntries, toFlagsRecord } from "../parsing/spellings.ts";
import { validateCommandSections } from "../sections.ts";
import type {
	Awaitable,
	CommandSection,
	FlagsDef,
	InferFlags,
	InvocationIO,
	MergeFlags,
	MergeProviders,
	CommandSectionInput,
	NoKeys,
} from "../types.ts";
import type {
	ContextOwnedFlags,
	FlagRecordErrors,
	FlagsInput,
	DefinedFlags,
} from "../validation/flags.brands.ts";
import type {
	IsAny,
	IsStaticTuple,
	IsUnion,
	IsClosedName,
	UnionToIntersection,
} from "../validation/shared.ts";

/** Upper bound for phantom name-to-value context maps. */
export type ContextMap = object;

const defining: unique symbol = Symbol("crust.defining");
declare const contextProof: unique symbol;

/** @internal Immutable defining data retained through public structural copies. */
export interface Defining<T> {
	readonly [defining]: T;
}

/** @internal */
export type DefiningOf<T> = T extends Defining<unknown> ? T[typeof defining] : T;

/** @internal */
export function definingOf<T extends Defining<unknown>>(value: T): T[typeof defining] {
	return value[defining];
}

/** @internal A value whose defining data is the sealed value itself. */
type Sealed<T> = T & Defining<Sealed<T>>;

/** @internal */
function seal<T extends object>(value: T): Sealed<T> {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `sealHandle(value, value)` stores the original object under the brand, then freezes that same object; its inferred brand points to `T`, not recursively to the branded `T`.
	return sealHandle(value, value) as Sealed<T>;
}

/** @internal Freeze a public handle whose defining data is a separate record. */
export function sealHandle<T extends object, D>(handle: T, data: D): T & Defining<D> {
	return Object.freeze(Object.assign(handle, { [defining]: data }));
}

/**
 * Adapter hook: the Context sources a bag was built from, exposed as a
 * non-enumerable symbol property. Reading it never starts construction.
 */
export const contextSources: unique symbol = Symbol.for("crust.contextSources");

/** Lazy, invocation-scoped Context values. Reading a property starts construction. */
export type ContextBag<Deps extends ContextMap = NoKeys> = {
	readonly [K in keyof Deps]: Promise<Deps[K]>;
} & {
	// Optional: hand-built bags (tests) omit it; resolver bags always define it.
	readonly [contextSources]?: ReadonlyArray<AnyContextFactory | AnyContextInstance>;
};

export interface ContextInstance<
	Name extends string = string,
	Value = unknown,
	OF extends FlagsDef = FlagsDef,
	Deps extends ContextMap = Record<string, ContextValue>,
	// Flags a command that uses this Context parses: its own and its setup dependencies', transitively.
	UF extends FlagsDef = OF,
> extends Defining<ContextInstance<Name, Value, OF, Deps, UF>> {
	// Owned flags are invariant; `keyof Deps` stays out of this check, which would make `Deps` invariant too.
	readonly [contextProof]?: string extends keyof OF ? unknown : (state: OF) => void;
	readonly name: Name;
	readonly ownedFlags: FlagsDef;
	/** Validated {@link ContextBuilder.sections}, frozen at declaration. */
	readonly sections: ReadonlyArray<CommandSection>;
	/** @internal — declared direct dependency factories */
	readonly use: ReadonlyArray<AnyContextFactory>;
	/** @internal defining factory, for adapters that identify Contexts by factory */
	readonly factory: AnyContextFactory;
	setup(input: ContextSetup<OF, ContextMap>): Awaitable<Value>;
	readonly _ownedFlags?: OF;
	/**
	 * @internal — phantom carrying the transitive dependency closure. Contravariant: an instance
	 * that needs less, such as an `.of()` value, stands in for one that needs more.
	 */
	readonly _deps?: (deps: Deps) => void;
	/** @internal — phantom carrying the flags a `.use()` of an Extension providing it installs */
	readonly _useFlags?: UF;
}

/**
 * Any Context instance: the open bound for provider lists; never evidence for trusted attachment.
 * Not an instantiation of {@link ContextInstance}: its owned flags are invariant, so no single
 * `OF` covers them all. `_deps` takes `never`, the bound of a contravariant phantom.
 */
export interface AnyContextInstance extends Defining<AnyContextInstance> {
	readonly name: string;
	readonly ownedFlags: FlagsDef;
	readonly sections: ReadonlyArray<CommandSection>;
	readonly use: ReadonlyArray<AnyContextFactory>;
	readonly factory: AnyContextFactory;
	// A method, so its parameter is compared both ways: each instance's setup reads its own flags.
	setup(input: ContextSetup<FlagsDef, ContextMap>): Awaitable<unknown>;
	readonly _ownedFlags?: FlagsDef;
	readonly _deps?: (deps: never) => void;
	readonly _useFlags?: FlagsDef;
}

/** Whatever a Context setup produces, erased at the runtime registry. */
export type ContextValue = Awaited<ReturnType<AnyContextInstance["setup"]>>;

/** Invocation input passed to a Context's `.setup()` callback; factory options arrive as its second parameter. */
export interface ContextSetup<
	OF extends FlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
> extends InvocationIO {
	/** The invocation's cancellation signal; pass it to cancellable setup work. */
	readonly signal: AbortSignal;
	readonly flags: InferFlags<OF>;
	readonly ctx: ContextBag<Deps>;
	/**
	 * Registers cleanup on the invocation's disposal stack: callbacks run after
	 * post-run hooks in reverse registration order. Throws once setup has settled.
	 */
	readonly defer: (cleanup: () => void | PromiseLike<void>) => void;
}

export interface ContextFactory<
	Name extends string,
	Options,
	Value,
	OF extends FlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
	// Flags a command that uses this Context parses: its own and its setup dependencies', transitively.
	UF extends FlagsDef = OF,
> extends Defining<ContextFactory<Name, Options, Value, OF, Deps, UF>> {
	/** Options may be omitted when their type accepts `undefined` (including no-option `void`). */
	(
		...options: undefined extends Options ? [options?: Options] : [options: Options]
	): ContextInstance<Name, Value, OF, Deps, UF>;
	readonly contextName: Name;
	/** @internal — declared direct dependency factories */
	readonly use: ReadonlyArray<AnyContextFactory>;
	/** @internal — owned flags, installed on the commands that use this Context */
	readonly ownedFlags: FlagsDef;
	of(value: Value): ContextInstance<Name, Value, OF, NoKeys, UF>;
	readonly _deps?: Deps;
	/** @internal — phantom carrying the flags `.use()` installs */
	readonly _useFlags?: UF;
}

/**
 * Any Context factory, whatever its options, value, flags, and dependencies: the open bound for
 * `.use()` lists. Not an instantiation of {@link ContextFactory}: a factory's `Deps` is both
 * produced (`_deps`) and demanded (its instances' `_deps`), so no single `Deps` covers them all.
 */
export interface AnyContextFactory extends Defining<AnyContextFactory> {
	// A required `never` first argument: a factory taking any options fits, and an erased one cannot
	// be called, not even with no arguments, since its options may be required.
	(options: never, ...rest: Array<never>): AnyContextInstance;
	readonly contextName: string;
	readonly use: ReadonlyArray<AnyContextFactory>;
	readonly ownedFlags: FlagsDef;
	// `never`, as the options above: an erased factory's value type is unknown, so no value is known to fit it.
	of(value: never): AnyContextInstance;
	readonly _deps?: ContextMap;
	readonly _useFlags?: FlagsDef;
}

type NamedOutput<Name extends string, Value> =
	IsClosedName<Name> extends false
		? Record<string, Awaited<Value>>
		: IsUnion<Name> extends true
			? Record<string, Awaited<Value>>
			: { [K in Name]: Awaited<Value> };

type ContextOutput<C> = C extends AnyContextInstance
	? DefiningOf<C> extends {
			readonly name: infer Name extends string;
			setup(...input: Array<never>): Awaitable<infer Value>;
		}
		? NamedOutput<Name, Value>
		: never
	: never;

// `[...Init, Last]` never matches a tuple with an optional tail (`[A, B?]`), so such tuples
// fold over their required prefix, which head-first recursion used to visit. Tuples that end
// in a required element skip the extra pass.
type FoldableContexts<Cs extends ReadonlyArray<unknown>> = Cs extends readonly [
	...Array<unknown>,
	unknown,
]
	? Cs
	: RequiredPrefix<Cs>;

type RequiredPrefix<
	Cs extends ReadonlyArray<unknown>,
	Acc extends Array<unknown> = [],
> = Cs extends readonly [infer H, ...infer T] ? RequiredPrefix<T, [...Acc, H]> : Acc;

// Folds from the last Context so the tail-recursive walk keeps last-write-wins
// nesting while one `.provide()` takes 46+ Contexts without TS2589.
type StaticContextsOutput<Cs extends ReadonlyArray<unknown>, Acc = NoKeys> = Cs extends readonly [
	...infer Init,
	infer Last,
]
	? StaticContextsOutput<Init, MergeProviders<ContextOutput<Last>, Acc>>
	: Acc;

export type ContextsOutput<Cs extends ReadonlyArray<AnyContextInstance>> =
	IsStaticTuple<Cs> extends true
		? StaticContextsOutput<FoldableContexts<Cs>>
		: Cs[number] extends never
			? NoKeys
			: Record<
					string,
					ContextOutput<Cs[number]> extends infer O
						? O extends unknown
							? O[keyof O]
							: never
						: never
				>;

type StaticContextsOwnedFlags<
	Cs extends ReadonlyArray<unknown>,
	Acc extends FlagsDef = NoKeys,
> = Cs extends readonly [...infer Init, infer Last]
	? StaticContextsOwnedFlags<Init, MergeFlags<ContextOwnedFlags<Last>, Acc>>
	: Acc;

export type ContextsOwnedFlags<Cs extends ReadonlyArray<AnyContextInstance>> =
	IsStaticTuple<Cs> extends true
		? StaticContextsOwnedFlags<FoldableContexts<Cs>>
		: keyof UnionToIntersection<ContextOwnedFlags<Cs[number]>> extends never
			? NoKeys
			: FlagsDef;

/** @internal The Context name a factory or instance provides. */
export function contextNameOf(source: AnyContextInstance | AnyContextFactory): string {
	return "contextName" in source ? source.contextName : source.name;
}

/** Check only declared availability; setup, callback values, and cycles belong to invocation. */
export function validateContextAvailability(
	contexts: ReadonlyArray<AnyContextInstance>,
	sources: ReadonlyArray<AnyContextInstance | AnyContextFactory>,
): void {
	// Last wins, as in the resolver.
	const providers = new Map(contexts.map((instance) => [instance.name, instance]));
	const visited = new Set<AnyContextInstance | AnyContextFactory>();
	const visit = (source: AnyContextInstance | AnyContextFactory): void => {
		if (visited.has(source)) {
			return;
		}
		visited.add(source);
		const name = contextNameOf(source);
		const provider = providers.get(name);
		if (!provider) {
			throw new CrustError("DEFINITION", `No provider for Context "${name}"`, {
				subject: "context",
				name,
				reason: "missing-context",
			});
		}
		// A demanded factory needs what its provider's setup uses: nothing for an `.of()` value.
		for (const dependency of ("contextName" in source ? provider : source).use) {
			visit(dependency);
		}
	};
	for (const source of sources) {
		visit(source);
	}
}

// The value is read from the instances' setup, not from `.of()`'s parameter: an erased factory's
// takes `never`, and its value is unknown.
type FactoryOutput<F> = F extends AnyContextFactory
	? DefiningOf<F> extends {
			readonly contextName: infer Name extends string;
			(...options: never): { setup(...input: Array<never>): Awaitable<infer Value> };
		}
		? NamedOutput<Name, Value>
		: never
	: never;

// Tail-recursive accumulators let one `.use()` take 46+ Contexts without TS2589.
type FactoriesOutput<
	Fs extends ReadonlyArray<AnyContextFactory>,
	Acc = NoKeys,
> = Fs extends readonly [infer H, ...infer T extends ReadonlyArray<AnyContextFactory>]
	? FactoriesOutput<T, Acc & FactoryOutput<H>>
	: Acc;

type FactoryDeps<F> = F extends AnyContextFactory
	? DefiningOf<F> extends { readonly _deps?: infer Deps extends ContextMap }
		? Deps
		: NoKeys
	: NoKeys;
type FactoriesDeps<
	Fs extends ReadonlyArray<AnyContextFactory>,
	Acc = NoKeys,
> = Fs extends readonly [infer H, ...infer T extends ReadonlyArray<AnyContextFactory>]
	? FactoriesDeps<T, Acc & FactoryDeps<H>>
	: Acc;

// A widened factory or instance may own any flags.
type FactoryUseFlags<F> =
	DefiningOf<F> extends { readonly _useFlags?: infer UF extends FlagsDef }
		? IsAny<UF> extends true
			? FlagsDef
			: UF
		: NoKeys;

/** Flags a command parses for the Contexts it uses: their own and their dependencies', transitively. */
export type ContextUseFlags<
	Fs extends ReadonlyArray<unknown>,
	Acc extends FlagsDef = NoKeys,
> = Fs extends readonly [infer H, ...infer T]
	? ContextUseFlags<T, AppendedFlags<Acc, FactoryUseFlags<H>>>
	: // A widened rest may hold any flag-owning factories, so its flags stay open.
		[Fs[number]] extends [never]
		? Acc
		: IsUnion<FactoryUseFlags<Fs[number]>> extends true
			? AppendedFlags<Acc, FlagsDef>
			: keyof FactoryUseFlags<Fs[number]> extends never
				? Acc
				: AppendedFlags<Acc, FlagsDef>;

/** The Contexts a `.use()` reads: their values and their dependencies', transitively. */
export type ContextDependencies<Use extends ReadonlyArray<AnyContextFactory>> =
	IsStaticTuple<Use> extends true
		? FactoriesOutput<Use> & FactoriesDeps<Use>
		: Record<string, ContextValue>;

/**
 * The Contexts a `.use()` demands: only those it names. What their setups use is demanded
 * where each is provided, so a provided `.of()` value demands nothing more.
 */
export type ContextDemands<Use extends ReadonlyArray<AnyContextFactory>> =
	IsStaticTuple<Use> extends true ? FactoriesOutput<Use> : Record<string, ContextValue>;

export type ContextDepsOf<C> = C extends AnyContextInstance
	? DefiningOf<C> extends { readonly _deps?: (deps: infer Deps extends ContextMap) => void }
		? Deps
		: NoKeys
	: NoKeys;
// Tail-recursive so `.extend()` of an Extension providing 46+ Contexts avoids TS2589.
export type ContextsDependencies<
	Cs extends ReadonlyArray<AnyContextInstance>,
	Acc = NoKeys,
> = Cs extends readonly [infer H, ...infer T extends ReadonlyArray<AnyContextInstance>]
	? ContextsDependencies<T, Acc & ContextDepsOf<H>>
	: Acc;

/** Factory options inferred from a setup callback's optional second parameter. */
type ContextOptionsOf<Args extends ReadonlyArray<unknown>> = Args extends readonly []
	? void
	: Args[0];

/**
 * Immutable fluent Context authoring handle returned by {@link defineContext}.
 * `use`, `flags`, and `sections` append and return a new handle; `setup` ends the chain and
 * returns the callable {@link ContextFactory}. Callbacks are typed by the
 * declarations made before them.
 */
export interface ContextBuilder<
	Name extends string,
	Use extends ReadonlyArray<AnyContextFactory> = [],
	OF extends FlagsDef = NoKeys,
> {
	/** Declare Contexts setup reads from `ctx`; consumers must provide their transitive closure. */
	use<const Fs extends ReadonlyArray<AnyContextFactory>>(
		...factories: Fs
	): ContextBuilder<Name, readonly [...Use, ...Fs], OF>;
	/**
	 * Own flags, which setup reads from `flags`. A command parses them where its `ctx` exposes
	 * this Context: the providing command and inline `.command()` children after it, and
	 * reusable commands that `.use()` it (or a Context that depends on it).
	 * Takes one record keyed by flag name; repeated calls accumulate.
	 */
	flags<const F extends FlagsInput>(
		flags: F & FlagRecordErrors<F>,
	): ContextBuilder<Name, Use, AppendedFlags<OF, DefinedFlags<F>>>;
	/** Document only the providing command (the root for Extension-provided Contexts). */
	sections(...sections: ReadonlyArray<CommandSectionInput>): ContextBuilder<Name, Use, OF>;
	/**
	 * Finish the definition. `setup` runs lazily, once per invocation, when a
	 * consumer first reads the Context. Annotate its optional second parameter to
	 * accept factory options: `.setup((input, options: { url: string }) => …)`.
	 */
	setup<Value, Args extends readonly [options?: unknown] = []>(
		setup: (input: ContextSetup<OF, ContextDependencies<Use>>, ...args: Args) => Awaitable<Value>,
	): ContextFactory<
		Name,
		ContextOptionsOf<Args>,
		Value,
		OF,
		ContextDependencies<Use>,
		ContextUseFlags<Use, OF>
	>;
}

// Only a definitely empty record is dropped; a union of disjoint records also has no common keys.
type AppendedFlags<OF extends FlagsDef, F extends FlagsDef> =
	IsUnion<OF> extends true
		? OF & F
		: keyof OF extends never
			? F
			: IsUnion<F> extends true
				? OF & F
				: keyof F extends never
					? OF
					: OF & F;

/** The runtime handle behind every {@link ContextBuilder}; its public signatures add the types. */
interface ErasedContextBuilder {
	use(...factories: ReadonlyArray<AnyContextFactory>): ErasedContextBuilder;
	flags(record: FlagsInput): ErasedContextBuilder;
	sections(...inputs: ReadonlyArray<CommandSectionInput>): ErasedContextBuilder;
	setup(setup: ErasedContextSetup): AnyContextFactory;
}
type ErasedContextSetup = (
	input: ContextSetup<FlagsDef, ContextMap>,
	options: unknown,
) => Awaitable<ContextValue>;

function createContextBuilder(
	name: string,
	use: ReadonlyArray<AnyContextFactory>,
	ownedFlags: Readonly<FlagsDef>,
	sections: ReadonlyArray<CommandSection>,
): ErasedContextBuilder {
	const builder = {
		use: (...factories: ReadonlyArray<AnyContextFactory>) =>
			createContextBuilder(
				name,
				Object.freeze([...use, ...factories.map(definingOf)]),
				ownedFlags,
				sections,
			),
		// Snapshot and collision-check each call's definitions eagerly, like one combined list.
		flags: (record: FlagsInput) =>
			createContextBuilder(
				name,
				use,
				Object.freeze(toFlagsRecord(flagRecordEntries(record), ownedFlags)),
				sections,
			),
		sections: (...inputs: ReadonlyArray<CommandSectionInput>) =>
			createContextBuilder(
				name,
				use,
				ownedFlags,
				Object.freeze([...sections, ...validateCommandSections(name, inputs, "context")]),
			),
		setup: (setup: ErasedContextSetup) =>
			createContextFactory(name, use, ownedFlags, sections, setup),
	};
	return Object.freeze(builder);
}

function createContextFactory(
	name: string,
	use: ReadonlyArray<AnyContextFactory>,
	ownedFlags: Readonly<FlagsDef>,
	sections: ReadonlyArray<CommandSection>,
	setup: ErasedContextSetup,
): AnyContextFactory {
	const instance = (
		instanceUse: ReadonlyArray<AnyContextFactory>,
		run: AnyContextInstance["setup"],
	): AnyContextInstance => {
		const value = { name, ownedFlags, sections, use: instanceUse, factory: sealed, setup: run };
		return seal(value);
	};
	const factory = (options?: unknown): AnyContextInstance =>
		instance(use, (input: ContextSetup<FlagsDef, ContextMap>) => setup(input, options));
	factory.contextName = name;
	factory.use = use;
	factory.ownedFlags = ownedFlags;
	factory.of = (value: ContextValue): AnyContextInstance =>
		instance(Object.freeze([]), () => value);
	const sealed: AnyContextFactory = seal(factory);
	return sealed;
}

/**
 * Start an immutable fluent Context definition: a named, lazy command
 * dependency. Chain `.use()`, `.flags()`, and `.sections()`, then `.setup()` for the factory.
 */
export function defineContext<Name extends string>(name: Name): ContextBuilder<Name> {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the typed builder's name, flags and dependencies are type-only state over a run-time builder that is the same for every such state, so the erased builder is the typed one.
	return createContextBuilder(
		name,
		Object.freeze([]),
		Object.freeze({}),
		Object.freeze([]),
	) as ContextBuilder<Name>;
}

// Distributes over `F`, so no factory (`never`) has no value.
export type FactoryValueOf<F extends AnyContextFactory> = F extends unknown
	? DefiningOf<F> extends (...options: never) => {
			setup(...input: Array<never>): Awaitable<infer Value>;
		}
		? Awaited<Value>
		: never
	: never;
