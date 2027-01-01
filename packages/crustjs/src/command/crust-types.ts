import type { InferInput, InferOutput, StandardSchema } from "@crustjs/utils/schema";

import type { DefiningOf } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextValue,
	ContextMap,
	ContextsOutput,
	ContextsDependencies,
	ContextUseFlags,
} from "../api/context.ts";
import type {
	AnyExtension,
	AnyExtensionFactory,
	ExtensionData,
	ExtensionsProvidesOutput,
	RootMetaKey,
	UsedContexts,
	UseSource,
} from "../api/extension.ts";
import type { OutputDeclaration, OutputSchema } from "../parsing/schema.ts";
import type {
	ArgExtras,
	ArgsDef,
	CommandExtras,
	FlagExtras,
	FlagsDef,
	ValueFlagExtras,
	MergeContext,
	MergeFlags,
	MergeProviders,
	NoKeys,
} from "../types.ts";
import type { AttachedArgs } from "../validation/args.brands.ts";
import type {
	AttachedCommandSpellings,
	CommandDefinitionSpellings,
	ExtensionCommandDefs,
	GuaranteedAliases,
} from "../validation/commands.brands.ts";
import type {
	DeclaredDepsOf,
	DeclaredDependencyValuesBrand,
	DependencyValuesBrand,
	MismatchedDependencyNames,
	ValidateDeclaredDeps,
	ValidateExtensionProvides,
} from "../validation/contexts.brands.ts";
import type { ExtensionFlagDefsOf } from "../validation/flags.brands.ts";
import type {
	IsAny,
	IsClosedName,
	IsStaticTuple,
	IsUnion,
	KeysOfAnyBranch,
} from "../validation/shared.ts";
import type {
	CommandConfig,
	AnyCommandDefinition,
	CommandDefinitionData,
	CommandBuilder,
} from "./crust.ts";
import type { commandDefinitionInternal } from "./node.ts";
import type {
	CommandShape,
	commandMetadata,
	commandNeeds,
	commandProviders,
	commandScope,
} from "./typed-run.ts";

/** Erased implementation return type. Each public overload states the actual result. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- BuilderState intentionally erases every field to avoid comparing an inferred receiver's tree with a typed constraint.
export type AnyBuilder = BuilderFromState<BuilderState>;

// Unknown previous positional state remains open after appends.
export type AppendedArgs<A extends ArgsDef, NewA extends ArgsDef> = [A] extends [readonly []]
	? AttachedArgs<NewA>
	: readonly [...A, ...AttachedArgs<NewA>];

// Applies flags that reach a whole subtree (global Extension flags) to a shape and every
// descendant. Local parent flags never inherit and stay out.
type ShapeWithInheritedFlags<S, CF extends FlagsDef> = keyof CF extends never
	? S
	: S extends CommandShape<
				infer SA,
				infer SF,
				infer SC,
				infer SR,
				infer P,
				infer SE,
				infer Needs,
				infer Defaults,
				infer Meta
		  >
		? CommandShape<
				SA,
				MergeFlags<CF, SF>,
				{ [K in keyof SC]: ShapeWithInheritedFlags<SC[K], CF> },
				SR,
				P,
				SE,
				Needs,
				Defaults,
				Meta
			>
		: never;

export type DefinitionsTree<Ds extends ReadonlyArray<AnyCommandDefinition>> = [Ds] extends [
	readonly [
		{
			readonly name: infer N extends string;
			readonly [commandDefinitionInternal]: {
				readonly _aliases?: infer Al extends ReadonlyArray<string>;
				readonly _shape?: infer S;
			};
		},
	],
]
	? IsUnion<N> extends true
		? DefinitionsTreeSlow<Ds>
		: IsUnion<Ds[number]> extends true
			? DefinitionsTreeSlow<Ds>
			: IsClosedName<N> extends true
				? { [K in N | GuaranteedAliases<Al>]: S }
				: DefinitionsTreeSlow<Ds>
	: DefinitionsTreeSlow<Ds>;

type DefinitionsTreeSlow<Ds extends ReadonlyArray<AnyCommandDefinition>> =
	string extends AttachedCommandSpellings<Ds>
		? Record<string, CommandShape | PossibleShape<Ds[number]>> & KnownDefinitionTree<Ds>
		: DefinitionEntries<Ds[number]>;

// Runtime-only paths stay open for run/at. Preserve only the placement evidence
// so a conditional definition or dynamic name cannot hide an invalid override.
type PossibleShape<D> = D extends {
	readonly [commandDefinitionInternal]: { readonly _shape?: infer S extends CommandShape };
}
	? S extends CommandShape<
			ArgsDef,
			FlagsDef,
			infer C,
			unknown,
			infer P,
			ReadonlyArray<unknown> | undefined,
			infer Needs,
			infer Defaults
		>
		? CommandShape<
				ArgsDef,
				FlagsDef,
				C,
				unknown,
				P,
				ReadonlyArray<unknown> | undefined,
				Needs,
				Defaults
			>
		: never
	: never;

// Map each definition to its own name and aliases instead of searching every sibling per spelling.
type DefinitionEntries<Defs> = {
	[D in Defs as CommandDefinitionSpellings<D>]: CommandDefinitionData<D> extends {
		readonly _shape?: infer S extends CommandShape;
	}
		? S
		: never;
};

// Accumulates in tail position so a long batch with a runtime-only name stays clear of TS2589.
type KnownDefinitionTree<Ds extends ReadonlyArray<unknown>, Acc = NoKeys> =
	IsUnion<Ds> extends true
		? Acc
		: Ds extends readonly [infer H, ...infer T]
			? KnownDefinitionTree<T, Acc & (IsUnion<H> extends true ? NoKeys : DefinitionEntries<H>)>
			: Acc;

type ExtensionCheckAt<Checks, I> = I extends keyof Checks ? Checks[I] : never;

// Extension-tuple walks below accumulate in tail position so one `.extend()` takes 45+
// Extensions without TS2589; intersections keep their member order.
type ExtensionCommands<
	Es extends ReadonlyArray<AnyExtension>,
	Acc extends ReadonlyArray<unknown> = readonly [],
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? ExtensionCommands<T, readonly [...Acc, ...ExtensionCommandDefs<H>]>
	: Es extends readonly [...infer T extends ReadonlyArray<AnyExtension>, infer Last]
		? // Keep known children before the open index so their placement checks survive.
			ExtensionCommands<T, readonly [...Acc, ...ExtensionCommandDefs<Last>]>
		: readonly [
				...Acc,
				...(ExtensionCommandDefs<Es[number]>[number] extends never
					? readonly []
					: ReadonlyArray<AnyCommandDefinition>),
			];

type ExtensionProviders<E> = [E] extends [never]
	? []
	: DefiningOf<E> extends { provide?: infer P extends ReadonlyArray<AnyContextInstance> }
		? P
		: [];

// A provider supplies a value only. Every command parses the flags of Contexts that hooks use.
type ExtensionHookFlags<E> = [E] extends [never]
	? NoKeys
	: DefiningOf<E> extends { readonly _hookFlags?: infer F extends FlagsDef }
		? F
		: NoKeys;

type ContributedFlags<E, FlagScope extends "root" | "global"> = ExtensionFlagDefsOf<E, FlagScope> &
	ExtensionHookFlags<E>;

// A variable-length spread can open either scope independently.
type OpenFlags<F> = keyof F extends never ? NoKeys : FlagsDef;

// Accumulate both scopes in one pass. Each tuple split is costly on wide .extend() calls.
type ExtensionFlags<
	Es extends ReadonlyArray<AnyExtension>,
	Root = NoKeys,
	Global = NoKeys,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? ExtensionFlags<T, Root & ContributedFlags<H, "root">, Global & ContributedFlags<H, "global">>
	: Es extends readonly []
		? { root: Root; global: Global }
		: {
				root: Root & OpenFlags<ContributedFlags<Es[number], "root">>;
				global: Global & OpenFlags<ContributedFlags<Es[number], "global">>;
			};

type UseSourceFlags<S> = ContextUseFlags<
	S extends AnyContextFactory
		? [S]
		: ExtensionProviders<S extends AnyExtensionFactory ? ReturnType<S> : S>
>;

type UseSourcesFlags<Us extends ReadonlyArray<unknown>, Acc = NoKeys> = Us extends readonly [
	infer H,
	...infer T,
]
	? UseSourcesFlags<T, Acc & UseSourceFlags<H>>
	: Acc;

/** Flags a command parses for a `.use()` call: an Extension stands for the Contexts it provides. */
type UsedContextFlags<Us extends ReadonlyArray<UseSource>> =
	Us extends ReadonlyArray<AnyContextFactory>
		? ContextUseFlags<Us>
		: IsStaticTuple<Us> extends true
			? UseSourcesFlags<Us>
			: FlagsDef;

type TreeWithInheritedFlags<Tree, F extends FlagsDef> = {
	[K in keyof Tree]: ShapeWithInheritedFlags<Tree[K], F>;
};

// Recursive Extension flags (and the flags of Contexts Extension hooks use) reach every command
// at runtime, whenever it was added, so stored
// shapes leave them out and readers apply the accumulated set once. Flagging the tree on each
// `.extend()` nested one mapped type per call (TS2589 at about 50 calls), and resolving it
// eagerly instead re-walked every existing command per call. Leaving them out also keeps the
// stored tree independent of where `.add()` sits relative to `.extend()`.
export type TreeWithRecursiveFlags<Tree extends object, R extends FlagsDef> = keyof R extends never
	? Tree
	: TreeWithInheritedFlags<Tree, R>;

/** One shape for a command, whether read by run/at or attached to another command. */
export type AppShape<
	A extends ArgsDef,
	F extends FlagsDef,
	Tree extends object,
	Result,
	S extends AnyBuilderFacts,
	Ctx extends ContextMap,
	Meta = NoKeys,
> = CommandShape<
	A,
	F,
	TreeWithRecursiveFlags<Tree, S["recursiveFlags"]>,
	Result,
	ProvidersOf<S>,
	ActionEvents<S>,
	Outstanding<S>,
	CommandScope<S, Ctx>,
	CommandKeys extends never ? never : Meta
>;

// A union or open id might name another Extension at runtime.
type LiteralId<Id extends string> =
	IsUnion<Id> extends true ? never : IsClosedName<Id> extends true ? Id : never;

// Every possible id must be taken. The intersection keeps a generic Seen from forcing a duplicate.
type DuplicateId<Id, Seen> = string extends Id | Seen
	? never
	: [Id] extends [Seen]
		? Id & Seen
		: never;

// Keep each union in its own slot until all required literals in the batch are known.
type DuplicateChoices<Choices, Seen> = Choices extends [infer Id] ? DuplicateId<Id, Seen> : never;

// Inferring the id inside Defining<…> makes TypeScript relate the entire Extension record.
type SealedId<E extends AnyExtension> = DefiningOf<E>["id"];

// Only successful registrations count. Track root-only placement in the same pass as ids.
type Registrations<Es extends ReadonlyArray<AnyExtension>, Facts extends AnyBuilderFacts> =
	IsUnion<Es> extends true
		? CommonRegistrations<
				Es extends unknown
					? TupleRegistrations<Es, Facts["extensionIds"], Facts["rootOnly"]>
					: never
			>
		: TupleRegistrations<Es, Facts["extensionIds"], Facts["rootOnly"]>;

type IdKeys<Branch> = Branch extends { ids: infer Id extends string }
	? Record<Id & string, true>
	: never;

type CommonRegistrations<
	Branches extends { ids: string; duplicates: string; rootOnly: boolean },
	Valid extends Branches = Extract<Branches, { duplicates: never }>,
> = {
	ids: keyof IdKeys<Valid> & string;
	rootOnly: Valid["rootOnly"];
	duplicates: [Valid] extends [never] ? Branches["duplicates"] : never;
};

// Peel off required entries from either end of an open spread.
type TupleRegistrations<
	Es extends ReadonlyArray<AnyExtension>,
	Seen extends string,
	RootOnly extends boolean,
	Duplicates extends string = never,
	Choices = never,
> = [...Es] extends [infer H extends AnyExtension, ...infer T extends ReadonlyArray<AnyExtension>]
	? TupleRegistrations<
			T,
			Seen | LiteralId<SealedId<H>>,
			DefiningOf<H>["_scope"] extends "root" | undefined ? true : RootOnly,
			Duplicates | DuplicateId<LiteralId<SealedId<H>>, Seen>,
			Choices | (IsUnion<SealedId<H>> extends true ? [SealedId<H>] : never)
		>
	: [...Es] extends [...infer T extends ReadonlyArray<AnyExtension>, infer H extends AnyExtension]
		? TupleRegistrations<[H, ...T], Seen, RootOnly, Duplicates, Choices>
		: { ids: Seen; duplicates: Duplicates | DuplicateChoices<Choices, Seen>; rootOnly: RootOnly };

// A generic id can defer the never check. Reject only a definite duplicate, not a boolean.
type HasDuplicateId<Ids> = [Ids] extends [never] ? false : true;
type UniqueIds<Duplicates extends string> =
	HasDuplicateId<Duplicates> extends true
		? { readonly FIX_DUPLICATE_EXTENSION: `Extension id "${Duplicates}" is already registered` }
		: unknown;

/**
 * `required` covers this command and unresolved demands from its children. Descendants
 * inherit hook reads and explicit overrides. Only explicit providers outrank nearer defaults.
 */
export type BuilderFacts<
	Demands extends ContextMap = NoKeys,
	RequiredDeps extends ContextMap = NoKeys,
	Providers extends Record<string, ContextValue> = NoKeys,
	Defaults extends Record<string, ContextValue> = NoKeys,
	Ids extends string = never,
	RecursiveFlags extends FlagsDef = NoKeys,
	Output extends OutputState | undefined = InitialOutputState,
	Setups extends object = NoKeys,
	DefaultSetups extends object = NoKeys,
	PossibleIds extends string = never,
	Reads extends object = NoKeys,
	RootOnly extends boolean = false,
	Owned extends string = never,
> = {
	readonly owned: Owned;
	readonly rootOnly: RootOnly;
	// Definite registrations reject duplicates. Possible ones keep a dynamic
	// registration from being misdiagnosed as a missing Extension at entry.
	readonly extensionIds: Ids;
	readonly possibleIds: PossibleIds;
	readonly usedIds: Reads;
	readonly output: Output;
	readonly recursiveFlags: RecursiveFlags;
	readonly demands: {
		readonly hooks: Demands;
		readonly explicit: Providers;
		readonly setups: Setups;
	};
	readonly defaultSetups: DefaultSetups;
	readonly required: RequiredDeps;
	readonly providers: Providers;
	readonly defaults: Defaults;
};

export type AnyBuilderFacts = BuilderFacts<
	ContextMap,
	ContextMap,
	Record<string, ContextValue>,
	Record<string, ContextValue>,
	string,
	FlagsDef,
	OutputState | undefined,
	object,
	object,
	string,
	object,
	boolean,
	string
>;

export type ProvidersOf<S extends AnyBuilderFacts> = MergeProviders<S["defaults"], S["providers"]>;

// Omit<never, …> turns conflicting reads into an open map. Preserve the conflict
// through attachment unless an erased provider list left the supply open too.
type Uncovered<Needs, Supply> = keyof Needs extends keyof Supply
	? NoKeys
	: keyof Needs & keyof Supply extends never
		? Needs
		: [Needs] extends [never]
			? string extends keyof Supply
				? NoKeys
				: never
			: Omit<Needs, keyof Supply>;

/** Only the demands unsatisfied here travel up the tree. Never forward supplies to siblings. */
export type Outstanding<S extends AnyBuilderFacts> = Uncovered<S["required"], ProvidersOf<S>>;

// Keep setup dependencies keyed by their provider. An explicit value (including .of())
// replaces the entire setup, not just its result. Group the dependency functions, not
// their arguments: an empty .of() branch would absorb other reads under the same name.
type SetupsOf<C extends AnyContextInstance> = {
	[I in C as I["name"]]: NonNullable<DefiningOf<I>["_deps"]>;
};

// Conditional Extensions can contribute setups even when no default is guaranteed.
type ScopeNames<S extends AnyBuilderFacts> =
	| S["possibleIds"]
	| keyof S["usedIds"]
	| keyof S["providers"]
	| keyof S["defaults"]
	| keyof S["demands"]["hooks"]
	| (string extends keyof S["defaultSetups"] ? never : keyof S["defaultSetups"]);

// Without local providers, hooks or forwarded demands, commandNeeds already gives
// exactly the reads at this command. Keep that common case flat over long chains.
export type CommandScope<S extends AnyBuilderFacts, Ctx> = string extends keyof S["providers"] &
	keyof S["defaults"]
	? // A fully erased builder carries no proof. When only the Context supplies
		// are open, keep known owners on the child and its descendants.
		string extends S["owned"]
		? OpenOwner
		: [S["owned"]] extends [never]
			? NoKeys
			: ScopeData<BuilderFacts, NoKeys, S["owned"]>
	: ScopeNames<S> extends never
		? keyof S["required"] extends keyof Ctx
			? string extends S["owned"]
				? OpenOwner
				: NoKeys
			: ScopeData<S, Ctx>
		: ScopeData<S, Ctx>;

// Optional so a widened command still accepts definitions with no local owners.
type OpenOwner = { readonly owned?: string };
type OwnedAt<Here> = Here extends Placement
	? Here["owned"]
	: "owned" extends keyof Here
		? string
		: never;
type OpenScope<P extends Scope> = { [K in keyof Scope]: K extends "owned" ? string : P[K] };

type ScopeData<S extends AnyBuilderFacts, Ctx, Owned = S["owned"]> = {
	readonly owned: Owned;
	readonly possibleIds: S["possibleIds"];
	readonly usedIds: S["usedIds"];
	readonly reads: Ctx;
	readonly hooks: S["demands"]["hooks"];
	readonly setups: S["demands"]["setups"];
	readonly defaults: Uncovered<S["defaults"], S["providers"]>;
	readonly defaultSetups: S["defaultSetups"];
	readonly required: S["required"];
};

// Walk only failed trees, and only branches that forwarded the missing key.
type MissingPath<Name extends string, Tree, K extends string> = {
	[P in keyof Tree & string]: Tree[P] extends infer Child extends CommandShape
		? K extends keyof NonNullable<Child[typeof commandNeeds]>
			? MissingPath<`${Name} ${P}`, Child["children"], K>
			: never
		: never;
}[keyof Tree & string] extends infer Paths
	? [Paths] extends [never]
		? Name
		: Paths
	: never;

type ReadyUnless<Errors> = [Errors] extends [never] ? true : Errors;

export type EntryReadiness<
	Name extends string,
	Tree,
	S extends AnyBuilderFacts,
	Flags,
	Args extends ArgsDef,
	Meta,
	Missing extends string = string extends keyof Outstanding<S>
		? never
		: keyof Outstanding<S> & string,
> =
	IsAny<S> extends true
		? true | string
		: [Outstanding<S>] extends [never]
			? `Conflicting Context requirements in "${Name}"`
			: [Missing] extends [never]
				? ReadyUnless<
						| Unowned<Name, Meta, CommandKeys & keyof Meta, "commands", S["owned"]>
						| ([ArgKeys | FlagKeys] extends [never]
								? never
								: InputErrors<Name, Flags, Args, S["owned"]>)
						| ScopeErrors<Name, Tree, EmptyScope, S["providers"], ScopeData<S, NoKeys>>
					>
				: Missing extends unknown
					? MissingContext<MissingPath<Name, Tree, Missing> & string, Missing>
					: never;

/**
 * `schema` is the `.result()` schema; `actionReturn` holds the action's {@link ActionCompletion}
 * (`undefined` before any `.action()`), kept apart from the result the schema produces.
 */
type OutputState = {
	readonly schema: OutputSchema | undefined;
	readonly actionReturn: AnyActionCompletion | undefined;
	// Distinct stages survive builder unions and don't depend on strictNullChecks.
	readonly stage: "initial" | "action" | "print";
};

type InitialOutputState = {
	readonly stage: "initial" | "action";
	readonly schema: undefined;
	readonly actionReturn: AnyActionCompletion | undefined;
};

// `never` events: an action that never returns (see `ActionCompletion`).
type AnyActionCompletion = readonly [result: unknown, events: ReadonlyArray<unknown> | undefined];

/**
 * What an action returning `R` completes with: its awaited return and no events, or, when it
 * returns an async generator (an `async function*`), the generator's `return` value and the
 * values it yields. A promise of a generator is an ordinary result, as at runtime. `any` and
 * `never` stay whole; a union is taken member by member, since the runtime drains whichever
 * generator a call returns.
 */
type ActionCompletion<R> =
	IsAny<R> extends true
		? readonly [result: R, events: ReadonlyArray<unknown> | undefined]
		: [R] extends [never]
			? readonly [result: never, events: never]
			: [R] extends [string | number | boolean | void | undefined | null | bigint | symbol]
				? readonly [result: R, events: undefined]
				: R extends AsyncGenerator<infer Event, infer Returned>
					? readonly [result: Awaited<Returned>, events: ReadonlyArray<Event>]
					: readonly [result: Awaited<R>, events: undefined];

type OutputStateOf<S extends AnyBuilderFacts> = S["output"] extends OutputState
	? S["output"]
	: Exclude<S["output"], undefined>;

type OutputSchemaOf<S extends AnyBuilderFacts> = S["output"] extends {
	readonly schema: undefined;
}
	? never
	: Exclude<OutputStateOf<S>["schema"], undefined>;

export type ActionReturnOf<S extends AnyBuilderFacts> = OutputStateOf<S>["actionReturn"];

// A new action or schema could change the result that an existing printer expects.
export type BeforePrint<S extends AnyBuilderFacts> = "print" extends OutputStateOf<S>["stage"]
	? { readonly FIX_PRINT: "Set the action and result schema before .print()" }
	: unknown;

export type PrintedFacts<S extends AnyBuilderFacts> = Omit<S, "output"> & {
	readonly output: {
		readonly stage: "print";
		readonly schema: OutputStateOf<S>["schema"];
		readonly actionReturn: ActionReturnOf<S>;
	};
};

/**
 * What the action may return: anything, or the `.result()` schema's input (possibly awaited,
 * or the `return` value of an `async function*`).
 */
export type ActionReturn<S extends AnyBuilderFacts> = [OutputSchemaOf<S>] extends [never]
	? unknown
	: | InferInput<OutputSchemaOf<S>>
		| PromiseLike<InferInput<OutputSchemaOf<S>>>
		| AsyncGenerator<unknown, InferInput<OutputSchemaOf<S>>>;

/**
 * The values an async generator action yields; `undefined` for any other (or no) action. Erased
 * builder states (`AnyCrust`, whose `output` may be undefined, and states whose action return
 * is `any`) may hold any action, so stay open.
 */
export type ActionEvents<S extends AnyBuilderFacts> = undefined extends S["output"]
	? ReadonlyArray<unknown> | undefined
	: IsAny<ActionReturnOf<S>> extends true
		? ReadonlyArray<unknown> | undefined
		: ActionReturnOf<S> extends readonly [
					unknown,
					infer Events extends ReadonlyArray<unknown> | undefined,
			  ]
			? Events
			: undefined;

/**
 * The command result: the awaited action return (an `async function*`'s `return` value), or the
 * `.result()` schema's output, awaited too because the invocation resolves any promise the
 * schema returns.
 */
type ActionResult<S extends AnyBuilderFacts, R> = [OutputSchemaOf<S>] extends [never]
	? ActionCompletion<R>[0]
	: Awaited<InferOutput<OutputSchemaOf<S>>>;

// A declaration transforms nothing and is one thing: one type in and out, and not a union, whose
// members TypeScript could not tell apart when it checks the action's result.
export type DeclarationBrand<
	Return extends AnyActionCompletion | undefined,
	S extends OutputDeclaration,
> =
	IsUnion<S> extends true
		? {
				readonly FIX_OUTPUT: "A declaration without validate cannot be a union: declare one type, or validate";
			}
		: [InferInput<S>, InferOutput<S>] extends [InferOutput<S>, InferInput<S>]
			? ActionReturnBrand<Return, S>
			: {
					readonly FIX_OUTPUT: "A declaration without validate transforms nothing: its input and output types must be the same";
				};

// A declaration checks nothing at run time, so what dispatch hands it must have its type: the
// completed result (awaited, or an async generator's `return`), as `.result()` after `.action()`
// checks it. A validating schema checks that value itself. `.action()` puts it on `this`, outside
// the inference of the action's return, which keeps its cost to one evaluation per call.
export type DeclaredResultBrand<S extends AnyBuilderFacts, R> = [OutputSchemaOf<S>] extends [
	StandardSchema,
]
	? unknown
	: [ActionCompletion<R>[0]] extends [InferInput<OutputSchemaOf<S>>]
		? unknown
		: {
				readonly FIX_OUTPUT: "The action's completed result does not match this output declaration's type";
			};

// `.result()` after `.action()` checks the action's result against the new schema;
// a state that may have no action (see `InitialOutputState`) has nothing to check.
export type ActionReturnBrand<
	Return extends AnyActionCompletion | undefined,
	S extends OutputSchema,
> = undefined extends Return
	? unknown
	: [NonNullable<Return>[0]] extends [InferInput<S>]
		? unknown
		: {
				readonly FIX_OUTPUT: "The action's result does not match this output schema's input type";
			};

/**
 * The result after `.result(schema)`: the schema's awaited output. A declaration validates
 * nothing, so before an action is known its result is whatever the builder's action returns,
 * `undefined` without one: `unknown`.
 */
type OutputResult<Return extends AnyActionCompletion | undefined, S extends OutputSchema> = [
	S,
] extends [StandardSchema]
	? Awaited<InferOutput<S>>
	: undefined extends Return
		? unknown
		: Awaited<InferOutput<S>>;

export type AfterFlags<State extends BuilderState, F extends FlagsDef> = CommandBuilder<
	State["name"],
	State["flags"] & F,
	State["args"],
	State["ctx"],
	State["tree"],
	State["facts"],
	State["result"],
	State["meta"]
>;

// A conditional slot requires only an id shared by all alternatives.
type UsedId<Source> =
	DefiningOf<Source> extends { readonly id: infer Id extends string } ? LiteralId<Id> : never;

// Fixed arguments on either side of an open spread still require installation.
type UsedIds<Us extends ReadonlyArray<unknown>, Seen extends string = never> = [...Us] extends [
	infer H,
	...infer T,
]
	? UsedIds<T, Seen | UsedId<H>>
	: [...Us] extends [...infer T, infer H]
		? UsedIds<T, Seen | UsedId<H>>
		: Seen;

export type AfterUse<
	Name extends string,
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	Result,
	Us extends ReadonlyArray<UseSource>,
	Meta extends CommandConfig | undefined,
> = CommandBuilder<
	Name,
	Flags & UsedContextFlags<Us>,
	A,
	MergeContext<Ctx, UsedContexts<Us>>,
	Tree,
	// Keep facts flat so attaching many Context consumers does not repeatedly expand intersections.
	BuilderFacts<
		Facts["demands"]["hooks"],
		Facts["required"] & UsedContexts<Us>,
		Facts["providers"],
		Facts["defaults"],
		Facts["extensionIds"],
		Facts["recursiveFlags"],
		Facts["output"],
		Facts["demands"]["setups"],
		Facts["defaultSetups"],
		Facts["possibleIds"],
		Us extends ReadonlyArray<AnyContextFactory>
			? Facts["usedIds"]
			: IsUnion<Us> extends true
				? Facts["usedIds"]
				: Facts["usedIds"] & Record<UsedIds<Us>, true>,
		Facts["rootOnly"],
		Facts["owned"]
	>,
	Result,
	Meta
>;

export type AfterProvide<
	Name extends string,
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	Result,
	Cs extends ReadonlyArray<AnyContextInstance>,
	Meta extends CommandConfig | undefined,
> = CommandBuilder<
	Name,
	Flags,
	A,
	Ctx,
	Tree,
	BuilderFacts<
		Facts["demands"]["hooks"],
		Facts["required"] & ContextsDependencies<Cs>,
		MergeProviders<Facts["providers"], ContextsOutput<Cs>>,
		Facts["defaults"],
		Facts["extensionIds"],
		Facts["recursiveFlags"],
		Facts["output"],
		Facts["demands"]["setups"] & SetupsOf<Cs[number]>,
		Facts["defaultSetups"],
		Facts["possibleIds"],
		Facts["usedIds"],
		Facts["rootOnly"],
		Facts["owned"]
	>,
	Result,
	Meta
>;

export type AfterAction<
	Name extends string,
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	R,
	Meta extends CommandConfig | undefined,
> = CommandBuilder<
	Name,
	Flags,
	A,
	Ctx,
	Tree,
	BuilderFacts<
		Facts["demands"]["hooks"],
		Facts["required"],
		Facts["providers"],
		Facts["defaults"],
		Facts["extensionIds"],
		Facts["recursiveFlags"],
		{
			readonly schema: OutputStateOf<Facts>["schema"];
			readonly actionReturn: ActionCompletion<R>;
			readonly stage: "action";
		},
		Facts["demands"]["setups"],
		Facts["defaultSetups"],
		Facts["possibleIds"],
		Facts["usedIds"],
		Facts["rootOnly"],
		Facts["owned"]
	>,
	ActionResult<Facts, R>,
	Meta
>;

export type AfterOutput<
	Name extends string,
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	S extends OutputSchema,
	Meta extends CommandConfig | undefined,
> = CommandBuilder<
	Name,
	Flags,
	A,
	Ctx,
	Tree,
	BuilderFacts<
		Facts["demands"]["hooks"],
		Facts["required"],
		Facts["providers"],
		Facts["defaults"],
		Facts["extensionIds"],
		Facts["recursiveFlags"],
		{
			readonly schema: S;
			readonly actionReturn: ActionReturnOf<Facts>;
			readonly stage: OutputStateOf<Facts>["stage"];
		},
		Facts["demands"]["setups"],
		Facts["defaultSetups"],
		Facts["possibleIds"],
		Facts["usedIds"],
		Facts["rootOnly"],
		Facts["owned"]
	>,
	OutputResult<ActionReturnOf<Facts>, S>,
	Meta
>;

// After the id check, skip the per-Extension checks for handles like help() and version():
// no Contexts, commands or hook dependencies, and the root has the required metadata.
type IsSimpleExtMember<E, Defined extends RootMetaKey> = E extends unknown
	? DefiningOf<E> extends {
			readonly _deps?: infer D;
			readonly _hookDeps?: infer HD;
			readonly _hookFlags?: infer HF;
			readonly provide: readonly [];
			readonly commands: readonly [];
			readonly _metaKeys?: Defined;
		}
		? [keyof NonNullable<D> | keyof NonNullable<HD> | keyof NonNullable<HF>] extends [never]
			? true
			: false
		: false
	: never;

type ExtendedDefaults<
	S extends AnyBuilderFacts,
	Es extends ReadonlyArray<AnyExtension>,
> = MergeProviders<S["defaults"], ExtensionsProvidesOutput<Es>>;

// Hook and contributed command demands are unconditional. A default's setup is not.
type ExtensionRequirements<Es extends ReadonlyArray<AnyExtension>> = ExtensionDemandValues<Es> &
	DeclaredDepsOf<ExtensionCommandsOf<Es[number]>>;

type ExtensionCommandsOf<E> = E extends unknown ? ExtensionCommandDefs<E>[number] : never;
type DefaultsOf<E> = E extends unknown ? ExtensionProviders<E>[number] : never;

export type ExtendValidation<
	Es extends ReadonlyArray<AnyExtension>,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	Meta extends CommandConfig | undefined,
> = UniqueIds<Registrations<Es, Facts>["duplicates"]> &
	(IsSimpleExtMember<Es[number], DefinedRootMetaKeys<Meta>> extends true
		? unknown
		: {
				[I in keyof Es]: (keyof Facts["providers"] extends never
					? unknown
					: DeclaredDependencyValuesBrand<ExtensionRequirements<Es>, Facts["providers"]>) &
					(keyof ExtensionDemandValues<Es> extends never
						? unknown
						: DescendantValuesBrand<
								Tree,
								Facts["demands"] & { hooks: ExtensionDemandValues<Es> }
							>) &
					DefinitionDescendantValuesBrand<
						ExtensionCommands<Es>,
						Facts["demands"] & { hooks: ExtensionDemandValues<Es> }
					> &
					ExtensionCheckAt<ValidateExtensionProvides<Es, Facts["defaults"]>, I> &
					// Checked here, not in the constraint, so a missing key gets a readable brand.
					MissingRootMetaBrand<Es[I], DefinedRootMetaKeys<Meta>>;
			});

export type AfterExtend<
	Name extends string,
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	Result,
	Es extends ReadonlyArray<AnyExtension>,
	Meta extends CommandConfig | undefined,
	// Only dependency checks depend on the whole tuple being simple. A generic
	// hook can leave that decision unresolved even when the commands, providers
	// and flags contributed by its siblings are already known.
	Simple extends boolean = IsSimpleExtMember<Es[number], RootMetaKey> extends true ? true : false,
> = CommandBuilder<
	Name,
	Flags & ExtensionFlags<Es>["root"],
	A,
	Ctx,
	[ExtensionCommandsOf<Es[number]>] extends [never]
		? Tree
		: Tree & DefinitionsTree<ExtensionCommands<Es>>,
	BuilderFacts<
		Simple extends true
			? Facts["demands"]["hooks"]
			: Facts["demands"]["hooks"] & ExtensionDemandValues<Es>,
		Simple extends true ? Facts["required"] : Facts["required"] & ExtensionRequirements<Es>,
		Facts["providers"],
		[DefaultsOf<Es[number]>] extends [never] ? Facts["defaults"] : ExtendedDefaults<Facts, Es>,
		Registrations<Es, Facts>["ids"],
		Facts["recursiveFlags"] & ExtensionFlags<Es>["global"],
		Facts["output"],
		Facts["demands"]["setups"],
		[DefaultsOf<Es[number]>] extends [never]
			? Facts["defaultSetups"]
			: Facts["defaultSetups"] & SetupsOf<DefaultsOf<Es[number]>>,
		Facts["possibleIds"] | SealedId<Es[number]>,
		Facts["usedIds"],
		Registrations<Es, Facts>["rootOnly"],
		Facts["owned"] | NonNullable<DefiningOf<Es[number]>["_owned"]>
	>,
	Result,
	Meta
>;

export type AfterAdd<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
> = CommandBuilder<
	State["name"],
	State["flags"],
	State["args"],
	State["ctx"],
	State["tree"] & DefinitionsTree<Ds>,
	State["facts"] & AddedRequirements<State, Ds>,
	State["result"],
	State["meta"]
>;

// An `any` in a tuple absorbs its siblings in Ds[number]. Inspect those slots separately.
type KnownDemands<Ds extends ReadonlyArray<unknown>, Acc = NoKeys> = Ds extends readonly [
	infer Head,
	...infer Tail,
]
	? KnownDemands<Tail, IsAny<Head> extends true ? Acc : Acc & DeclaredDepsOf<Head>>
	: Acc;

type AddedDemands<Ds extends ReadonlyArray<unknown>> =
	IsAny<Ds[number]> extends true ? KnownDemands<Ds> : DeclaredDepsOf<Ds[number]>;

// Keep the facts flat over long chains: skip demands already covered by explicit supply
// or already recorded, and intersect only new obligations. A later .provide() may override
// an Extension default, so defaults can't discharge demands until the scope is complete.
export type AddedRequirements<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
> =
	AddedDepsSatisfied<Ds, State["facts"]["providers"]> extends true
		? NoKeys
		: // A prior read is not a provider. With a nested `any` it can match
			// each command yet lose a batch's stricter demands on a later provider.
			(
					Ds["length"] extends 1 ? AddedDepsSatisfied<Ds, State["facts"]["required"]> : false
			  ) extends true
			? NoKeys
			: { readonly required: Uncovered<AddedDemands<Ds>, State["facts"]["providers"]> };

type ExtensionHookDemand<E> = E extends AnyExtension
	? DefiningOf<E> extends { readonly _hookDeps?: infer HookDeps }
		? (deps: NonNullable<HookDeps>) => void
		: never
	: never;

// Intersect hook demands before an empty branch can erase another branch's keys.
type ExtensionDemandValues<Es extends ReadonlyArray<AnyExtension>> =
	ExtensionHookDemand<Es[number]> extends (deps: infer D extends ContextMap) => void ? D : NoKeys;

// Reject only keys with a value that definitely needs an owner. A conditional
// registration may cover a key; preparation checks the assembled definition.
type ArgKeys = Extract<keyof ArgExtras, string>;
type FlagKeys = Extract<keyof (FlagExtras & ValueFlagExtras), string>;
type CommandKeys = Extract<keyof CommandExtras, string>;

type UsesKey<D, Key extends string> = [D] extends [{ [P in Key]: infer Value }]
	? undefined extends Value
		? never
		: Key
	: never;

type Unowned<
	Path extends string,
	Def,
	Keys extends string,
	Surface extends string,
	Owned,
> = Keys extends unknown
	? `${Surface}:${Keys}` extends Owned
		? never
		: IsAny<Def> extends true
			? never
			: [UsesKey<Def, Keys>] extends [never]
				? never
				: `No Extension owns "${Keys}" on ${Surface} of "${Path}"; use .extend() on the command or an ancestor`
	: never;

// Inspect one definition at a time: two flags may have different keys, but
// when one flag is conditional, only a key present on every branch is required.
type FlagErrors<Path extends string, Flags, Owned> = {
	[N in keyof Flags & string]-?: Unowned<Path, Flags[N], FlagKeys & keyof Flags[N], "flags", Owned>;
}[keyof Flags & string];

type InputErrors<Path extends string, Flags, Args extends ArgsDef, Owned> =
	| FlagErrors<Path, Flags, Owned>
	| {
			[N in keyof Flags & string]-?: Flags[N] extends { type: "exclusive"; flags: infer F }
				? FlagErrors<Path, F, Owned>
				: never;
	  }[keyof Flags & string]
	| { [I in keyof Args]-?: Unowned<Path, Args[I], ArgKeys & keyof Args[I], "args", Owned> }[number];

// Most commands need no per-key checks. Cache one shape per set of owners,
// including members of exclusive flag groups.
type PlainFlag<Owned extends string> = { readonly type: unknown } & {
	[K in FlagKeys]?: `flags:${K}` extends Owned ? unknown : never;
};
type PlainInputs<Owned extends string> = {
	readonly [commandMetadata]?: {
		[K in keyof CommandConfig]?: K extends CommandKeys
			? `commands:${K}` extends Owned
				? unknown
				: never
			: unknown;
	};
	readonly flags: Readonly<
		Record<
			string,
			PlainFlag<Owned> & {
				readonly flags?: Readonly<Record<string, PlainFlag<Owned>>>;
			}
		>
	>;
	readonly args: ReadonlyArray<
		{ readonly type: unknown } & { [K in ArgKeys]?: `args:${K}` extends Owned ? unknown : never }
	>;
};

type Scope = {
	readonly owned: string;
	readonly installed: string;
	readonly explicit: unknown;
	readonly defaults: unknown;
	readonly setups: unknown;
	readonly hooks: unknown;
	readonly shadowed: boolean;
};

type EmptyScope = BuilderFacts["demands"] & {
	defaults: NoKeys;
	shadowed: false;
	owned: never;
	installed: never;
};

// Intersect dependencies across all selected providers and their possible setups.
type SetupReads<Setups, Names = keyof Setups> = Setups[Names & keyof Setups] extends (
	deps: infer D,
) => void
	? D
	: never;

type Placement = ScopeData<AnyBuilderFacts, unknown>;

// Path is never while assembling a definition: only explicit bindings are stable.
// At entry select the nearest remaining default, including its setup dependencies.
type ScopeErrors<
	Path extends string,
	Tree,
	Parent extends Scope,
	Local,
	Here extends Placement,
	Explicit = MergeProviders<Parent["explicit"], Local>,
	Active = [Path] extends [never] ? NoKeys : Uncovered<Here["defaults"], Explicit>,
	ActiveSetups = [Path] extends [never] ? NoKeys : Uncovered<Here["defaultSetups"], Explicit>,
	Current extends Scope = {
		installed: Parent["installed"] | Here["possibleIds"];
		owned: Parent["owned"] | Here["owned"];
		explicit: Explicit;
		defaults: MergeProviders<Parent["defaults"], Active>;
		setups: MergeProviders<Parent["setups"], Here["setups"] & ActiveSetups>;
		hooks: Parent["hooks"] & Here["hooks"];
		shadowed: keyof Parent["setups"] extends never
			? false
			: keyof Local | keyof Active extends never
				? Parent["shadowed"]
				: true;
	},
	Values = MergeProviders<Current["defaults"], Explicit>,
	DefaultReads = SetupReads<ActiveSetups>,
> =
	// Local explicit values have already been checked against this command's requirements.
	| ScopeMismatch<
			Path,
			MismatchedDependencyNames<
				Uncovered<Here["required"], Local> & Parent["hooks"] & DefaultReads,
				Values
			>
	  >
	| ShadowErrors<Path, Current, Here["reads"] & SetupReads<Here["setups"]> & DefaultReads>
	| MissingContext<Path, Exclude<keyof DefaultReads & string, keyof Values>>
	| MissingExtension<Path, Exclude<keyof Here["usedIds"] & string, Current["installed"]>>
	| TreeErrors<Path, Tree, Current>;

type MissingExtension<Path extends string, Id extends string> = [Path] extends [never]
	? never
	: Id extends unknown
		? `Extension "${Id}" needed by "${Path}" is not installed; use .extend() on the command or an ancestor`
		: never;

// Follow the selected setups, not just each factory's declared transitive closure:
// a same-value replacement may itself read different Contexts. Runtime checks cycles.
type ReachableReads<Setups, Names, Seen = never, New = Exclude<Names & keyof Setups, Seen>> = [
	New,
] extends [never]
	? SetupReads<Setups, Seen>
	: ReachableReads<Setups, keyof SetupReads<Setups, New>, Seen | New>;

// A replacement can break an inherited setup, but only if it runs in this subtree.
// Hooks read at every descendant; command actions and local setups read only here.
type ShadowErrors<
	Path extends string,
	Current extends Scope,
	Reads,
> = Current["shadowed"] extends true
	? ScopeMismatch<
			Path,
			MismatchedDependencyNames<
				ReachableReads<Current["setups"], keyof Reads | keyof Current["hooks"]>,
				MergeProviders<Current["defaults"], Current["explicit"]>
			>
		>
	: never;

type ScopeMismatch<Path extends string, K extends string> = [Path] extends [never]
	? K
	: `Context "${K}" provided to "${Path}" does not satisfy its declared value type`;

type MissingContext<Path extends string, K extends string> = string extends K
	? never
	: `Context "${K}" needed by "${Path}" is not provided; use .provide() on the command or an ancestor`;

type MissingOwner<Path extends string, S, Owned extends string> =
	S extends PlainInputs<Owned>
		? never
		: S extends {
					flags: infer F;
					args: infer A extends ArgsDef;
					readonly [commandMetadata]?: infer Meta;
			  }
			? | InputErrors<Path, F, A, Owned>
				| Unowned<Path, Meta, CommandKeys & keyof Meta, "commands", Owned>
			: never;

// Check siblings together before distributing over them. When an ancestor
// already covers every key there's no need to inspect individual definitions.
type ChildErrors<Path extends string, S, Parent extends Scope> =
	| ([ArgKeys | FlagKeys | CommandKeys] extends [never]
			? never
			: [Path] extends [never]
				? never
				: [S] extends [PlainInputs<Parent["owned"]>]
					? never
					: S extends { readonly [commandScope]?: infer Here }
						? MissingOwner<Path, S, Parent["owned"] | OwnedAt<Here>>
						: never)
	| ScopedChildErrors<Path, S, Parent>;

// Conditional commands retain every provider and child branch, including beside an empty branch.
type ScopedChildErrors<Path extends string, S, Parent extends Scope> = S extends {
	readonly children: infer Children;
	readonly [commandProviders]?: infer Local;
	readonly [commandScope]?: infer Here;
}
	? Here extends Placement
		? ScopeErrors<Path, Children, Parent, Uncovered<Local, Here["defaults"]>, Here>
		: | (keyof Parent["hooks"] extends never
					? never
					: ScopeMismatch<Path, MismatchedDependencyNames<Parent["hooks"], Local>>)
			| (Parent["shadowed"] extends true
					? S extends { readonly [commandNeeds]?: infer Needs }
						? ShadowErrors<Path, Parent, Needs>
						: never
					: never)
			| (KeysOfAnyBranch<Children> extends never
					? never
					: TreeErrors<Path, Children, "owned" extends keyof Here ? OpenScope<Parent> : Parent>)
	: never;

// A string index represents runtime-only paths; indexing by `keyof Tree` alone would
// drop the known children beside it.
type KnownChildren<Tree> = { [K in keyof Tree as string extends K ? never : K]: Tree[K] };
// Validate each shape once, not once per alias. Resolve spelling paths only for errors.
type ChildChecks<Path extends string, Tree, Parent extends Scope> =
	ChildErrors<Path, Tree[keyof Tree], Parent> extends infer Errors
		? [Path] extends [never]
			? Errors
			: [Errors] extends [never]
				? never
				: {
						[K in keyof Tree & string]: ChildErrors<`${Path} ${K}`, Tree[K], Parent>;
					}[keyof Tree & string]
		: never;

type TreeErrors<Path extends string, Tree, Parent extends Scope> = Tree extends unknown
	? keyof Tree extends never
		? never
		: string extends keyof Tree
			? | ChildChecks<Path, KnownChildren<Tree>, Parent>
				| ChildErrors<`${Path} ${string}`, Tree[string], Parent>
			: ChildChecks<Path, Tree, Parent>
	: never;

type ScopeDemands = AnyBuilderFacts["demands"];

type DescendantValuesBrand<Tree, D extends ScopeDemands> =
	TreeErrors<
		never,
		Tree,
		D & { defaults: NoKeys; shadowed: false; owned: never; installed: never }
	> extends infer Names extends string
		? DependencyValuesBrand<Names>
		: never;

export type ProvidedDescendantValuesBrand<
	Tree,
	Facts extends AnyBuilderFacts,
	Cs extends ReadonlyArray<AnyContextInstance>,
> = DescendantValuesBrand<
	Tree,
	Facts["demands"] & { explicit: ContextsOutput<Cs>; setups: SetupsOf<Cs[number]> }
>;

export type DefinitionDescendantValuesBrand<
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	D extends ScopeDemands,
	// Guard first: alias arguments are instantiated eagerly, even on the `unknown` branch.
> = keyof D["hooks"] | keyof D["explicit"] extends never
	? unknown
	: DescendantValuesBrand<DefinitionsTree<Ds>, D>;

export type ValidateAddedDeps<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
> = keyof State["facts"]["providers"] extends never
	? unknown
	: AddedDepsSatisfied<Ds, State["facts"]["providers"]> extends true
		? unknown
		: ValidateDeclaredDeps<State["facts"]["providers"], Ds, string>;

// Skip the diagnostic tuple on a chain of .add(command) calls. A union needs the full
// check: inferring its demands together can hide a dependency behind an empty branch.
type AddedDepsSatisfied<
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	Ctx,
> = Ds["length"] extends 1
	? IsUnion<Ds[number]> extends true
		? false
		: Ds[number][typeof commandDefinitionInternal] extends {
					readonly _deps?: infer Deps extends ContextMap;
			  }
			? keyof Deps extends keyof Ctx
				? [Ctx] extends [Deps]
					? true
					: false
				: false
			: false
	: IsAny<Ds[number]> extends true
		? false
		: BatchDepsSatisfied<Ds[number], Ctx>;

// Check the intersection as well as each command: even when a provider fits
// both reads separately, their combined requirements can reduce to `never`.
// For Object keys use the full per-key check: a provider intersection can
// match an inherited method on one member instead of the other member's value.
type BatchDepsSatisfied<D, Ctx, Keys = AddedDepsKeys<D>> = [Keys] extends [never]
	? true
	: [Keys, Keys & keyof typeof Object.prototype] extends [keyof Ctx, never]
		? CoveredBatchDeps<D, Ctx> extends (deps: infer Deps) => void
			? [Ctx] extends [Required<Deps>]
				? true
				: false
			: false
		: false;

type AddedDepsKeys<D> = D extends {
	readonly [commandDefinitionInternal]: { readonly _deps?: infer Deps };
}
	? KeysOfAnyBranch<Exclude<Deps, undefined>>
	: never;

// Distribute over commands so an empty branch cannot hide a demand. An open
// provider map can match an optional field without checking its value.
type CoveredBatchDeps<D, Ctx> = D extends {
	readonly [commandDefinitionInternal]: { readonly _deps?: infer Deps extends ContextMap };
}
	? IsUnion<Deps> extends true
		? false
		: [Ctx] extends [Required<Deps>]
			? (deps: Deps) => void
			: false
	: false;

// A generic method that names any class parameter is instantiated through a composite
// class+method mapper, which re-instantiates every object-valued argument on each call
// (O(n^2) over an `.add()` chain). Signatures that read all state off an inferred `this`
// name no class parameter and resolve it by property lookup instead. `State` is inferred from
// the receiver's properties, so a generic or polymorphic-`this` receiver resolves through its
// constraint. Cost: the state is now structural, so formerly phantom parameters (Facts) take
// part in assignability.
// The constraint is `any` on purpose: checking an inferred receiver against a structural
// constraint relates (and normalizes) its whole tree intersection on every call, O(n^2).
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the keys are `CommandBuilder`'s own state keys, and the members are `any` because a typed constraint is related against every inferred receiver, quadratic over a chain.
export type BuilderState = {
	// oxlint-disable-next-line typescript/no-explicit-any -- a typed constraint is related against every inferred receiver, quadratic over a chain, and `unknown` members cannot be indexed (`State["facts"]["demands"]`).
	readonly [K in keyof CommandBuilder["_state"]]: any;
};
// The declared `in` holds whatever the consumer's `strictFunctionTypes` says; with it off, a
// plain function parameter is bivariant and is inferred covariantly. `_contextProof` stays
// invariant through it, and `run()`/`at()` infer `State` from it alone (`_stateSink`).
export type StateSink<in State> = (state: State) => void;
// `State` is inferred both covariantly (`_state`) and contravariantly (`_stateIn`), so a union
// receiver whose branches differ in state finds no common `State` and the call is rejected.
export type StateReceiver<State> = {
	readonly _state: State;
	readonly _stateIn: (state: State) => void;
};
// Explicit type arguments skip `this` inference and bind `State` to this default. Rejecting
// the receiver beats typing the call against a broad state that drops every accumulated type.
// An explicit `State` such as `any` is not guarded: like a widened explicit `Ds`, it opts out.
export type ExplicitTypeArgumentsError = {
	readonly FIX_EXPLICIT_TYPE_ARGUMENTS: "Builder methods infer their type arguments; remove the explicit type arguments";
} & { readonly [K in keyof CommandBuilder["_state"]]: never };

/** The builder of a state, such as the one a `.group()` block's last call left. */
export type BuilderFromState<State extends BuilderState> = CommandBuilder<
	State["name"],
	State["flags"],
	State["args"],
	State["ctx"],
	State["tree"],
	State["facts"],
	State["result"],
	State["meta"]
>;

export type DefinedRootMetaKeys<Meta extends CommandConfig | undefined> = {
	// Not `Required<…>`: under `exactOptionalPropertyTypes` it keeps a declared `| undefined`.
	[K in RootMetaKey]: [Meta] extends [{ [P in K]-?: Exclude<CommandConfig[P], undefined> }]
		? K
		: never;
}[RootMetaKey];

type ExtensionMetaKeys<E> =
	DefiningOf<E> extends ExtensionData<
		infer _Deps,
		infer _Provide,
		infer _FlagDefs,
		infer _Commands,
		infer K,
		infer _HookDeps,
		infer _HookFlags
	>
		? K
		: never;

type MissingRootMetaMessage<K extends RootMetaKey> = K extends unknown
	? `Extension requires root metadata "${K}"; pass it to defineCommand(name, { ${K} })`
	: never;

/** Name missing metadata while accepting generic requirements covered by the root. */
type MissingRootMetaBrand<E, Defined extends RootMetaKey> =
	// Structural assignability still works when the conditional defers on generic metadata keys.
	| AnyExtension<Defined>
	| ([E] extends [AnyExtension<Defined>]
			? unknown
			: {
					readonly FIX_ROOT_META: MissingRootMetaMessage<Exclude<ExtensionMetaKeys<E>, Defined>>;
				});
