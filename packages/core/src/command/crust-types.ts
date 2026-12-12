import type { InferInput, InferOutput, StandardSchema } from "@crustjs/utils/schema";

import type { DefiningOf } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextValue,
	ContextMap,
	ContextsOutput,
	ContextsOwnedFlags,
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
	ArgsDef,
	FlagsDef,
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
	ExtensionsCommandSpellings,
} from "../validation/commands.brands.ts";
import type {
	DeclaredDepsOf,
	MissingDeclaredDependencyBrand,
	DeclaredDependencyValuesBrand,
	ValidateDeclaredDeps,
	ValidateExtensionProvides,
} from "../validation/contexts.brands.ts";
import type { RecursiveOwnFlags, ExtensionFlagDefsOf } from "../validation/flags.brands.ts";
import type {
	IsAny,
	IsClosedName,
	IsStaticTuple,
	IsUnion,
	KeysOfAnyBranch,
	KnownSpellings,
	UnionToIntersection,
} from "../validation/shared.ts";
import type {
	RootCommandMeta,
	CommandDefinition,
	AnyCommandDefinition,
	CommandDefinitionData,
	Crust,
} from "./crust.ts";
import type { commandDefinitionInternal } from "./node.ts";
import type { CommandShape, commandProviders } from "./typed-run.ts";

/**
 * A builder in any state, root or recipe: what the builder methods' implementations return, whose
 * overloads state each result.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the erased builder is the builder of `BuilderState`, whose members are `any` so that an inferred receiver is never related against a typed constraint.
export type AnyBuilder = BuilderFromState<BuilderState>;

/**
 * What a command recipe must return: a recipe builder, which carries the shape and dependency
 * evidence `defineCommand` and `.command()` read from it. The class itself, not its fields: a
 * record spread from the builder (whose private members it lacks) could pair the untouched
 * builder's types with another builder's node. "recipe" rules out a root application; the rest
 * of the state is erased (see `BuilderState`).
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the erased builder is the builder of `BuilderState`, whose members are `any` so that an inferred receiver is never related against a typed constraint.
export type CommandRecipeResult = BuilderFromState<BuilderState, "recipe">;

// Unknown previous positional state remains open after appends.
export type AppendedArgs<A extends ArgsDef, NewA extends ArgsDef> = [A] extends [readonly []]
	? AttachedArgs<NewA>
	: readonly [...A, ...AttachedArgs<NewA>];

export type ShapeOfBuilder<B> = [B] extends [never]
	? CommandShape<[], NoKeys, NoKeys, never, NoKeys>
	: B extends { readonly _recipeTypes: { shape: infer S extends CommandShape } }
		? S
		: never;

// Deps accumulated by `.use()` calls inside the recipe; `defineCommand` and
// `Crust.command()` extract them from the recipe's returned builder type.
// A conditionally-returning recipe (`cond ? cmd.use(a)... : cmd.use(b)...`)
// infers `B` as a union; the naked-`B` conditional distributes, so without
// merging, `Deps` would be a union whose `keyof` is the branches'
// INTERSECTION — disjoint demands would validate as demanding nothing. A
// conditional recipe demands the UNION of its branches' keys, so merge before
// any key extraction.
export type DepsOfBuilder<B> =
	UnionToIntersection<
		B extends { readonly _recipeTypes: { deps: infer Deps extends ContextMap } } ? Deps : NoKeys
	> extends infer Merged extends ContextMap
		? Merged
		: NoKeys;

// Match only established spellings; open siblings must not replace a known shape.
// Distribute over `D`: a variadic `.add(a, b)` passes the definition union, and a
// non-distributive check would infer the union of every sibling's shape.
type DefinitionEntryForSpelling<
	D,
	Spelling extends string,
	CF extends FlagsDef | false,
> = D extends unknown
	? CommandDefinitionData<D> extends { readonly _shape?: infer Shape extends CommandShape }
		? Spelling extends CommandDefinitionSpellings<D>
			? EntryShape<Shape, CF>
			: never
		: never
	: never;

// Applies flags that reach a whole subtree (recursive Extension flags) to a shape and every
// descendant. Local parent flags never inherit and stay out.
type ShapeWithInheritedFlags<S, CF extends FlagsDef> = keyof CF extends never
	? S
	: S extends CommandShape<infer SA, infer SF, infer SC, infer SR, infer P, infer SE>
		? CommandShape<
				SA,
				MergeFlags<CF, SF>,
				{ [K in keyof SC]: ShapeWithInheritedFlags<SC[K], CF> },
				SR,
				P,
				SE
			>
		: never;

// Inline `.command()` children inherit the parent's Context-owned flags at runtime
// (materialization seeds them with `parent.ownedFlags`), so the typed shape merges them too.
// Only one level: an inline child's own inline children merge them at their `.command()`,
// and a reusable child below parses only the Context flags it uses. The mark lets readers
// add Extension-provided Context flags to inline commands added before `.extend()`.
type InlineShape<S, CF extends FlagsDef> =
	S extends CommandShape<infer SA, infer SF, infer SC, infer SR, infer P, infer SE>
		? CommandShape<SA, keyof CF extends never ? SF : MergeFlags<CF, SF>, SC, SR, P, SE, true>
		: never;

// `false`: reusable definitions, which parse only the Context flags they use: the declared
// Contexts' (a same-name provider must own exactly those; see `checkProvidedContextFlags`).
type EntryShape<S, CF extends FlagsDef | false> = [CF] extends [FlagsDef] ? InlineShape<S, CF> : S;

export type DefinitionsTree<
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	CtxFlags extends FlagsDef | false = false,
> = [Ds] extends [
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
		? DefinitionsTreeSlow<Ds, CtxFlags>
		: IsUnion<Ds[number]> extends true
			? DefinitionsTreeSlow<Ds, CtxFlags>
			: IsClosedName<N | Al[number]> extends true
				? { [K in N | Al[number]]: EntryShape<S, CtxFlags> }
				: DefinitionsTreeSlow<Ds, CtxFlags>
	: DefinitionsTreeSlow<Ds, CtxFlags>;

type DefinitionsTreeSlow<
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	CtxFlags extends FlagsDef | false,
> =
	string extends AttachedCommandSpellings<Ds>
		? Record<string, CommandShape> & KnownDefinitionTree<Ds, CtxFlags>
		: {
				[K in CommandDefinitionSpellings<Ds[number]>]: DefinitionEntryForSpelling<
					Ds[number],
					K,
					CtxFlags
				>;
			};

// Accumulates in tail position so a long batch with a runtime-only name stays clear of TS2589.
type KnownDefinitionTree<
	Ds extends ReadonlyArray<unknown>,
	CF extends FlagsDef | false,
	Acc = NoKeys,
> =
	IsUnion<Ds> extends true
		? Acc
		: Ds extends readonly [infer H, ...infer T]
			? KnownDefinitionTree<
					T,
					CF,
					Acc &
						(IsUnion<H> extends true
							? NoKeys
							: {
									[K in CommandDefinitionSpellings<H>]: DefinitionEntryForSpelling<H, K, CF>;
								})
				>
			: Acc;

type ExtensionCheckAt<Checks, I> = I extends keyof Checks ? Checks[I] : never;

// Extension-tuple walks below accumulate in tail position so one `.extend()` takes 45+
// Extensions without TS2589; intersections keep their member order.
type ExtensionCommands<
	Es extends ReadonlyArray<AnyExtension>,
	Acc extends ReadonlyArray<unknown> = readonly [],
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? ExtensionCommands<T, readonly [...Acc, ...ExtensionCommandDefs<H>]>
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
type ExtensionOwnFlags<E> = [E] extends [never]
	? NoKeys
	: DefiningOf<E> extends { _flagDefs?: FlagsDef }
		? ExtensionFlagDefsOf<E>
		: NoKeys;
type ExtensionProvidedFlags<E> = ContextsOwnedFlags<ExtensionProviders<E>>;
/** Flags of the Contexts an Extension's hooks use: every command parses them. */
type ExtensionHookFlags<E> = [E] extends [never]
	? NoKeys
	: DefiningOf<E> extends { readonly _hookFlags?: infer F extends FlagsDef }
		? F
		: NoKeys;

// The root's: it provides the Extension Contexts, so it parses their flags too.
type ExtensionFlags<Es extends ReadonlyArray<AnyExtension>, Acc = NoKeys> = Es extends readonly [
	infer H,
	...infer T extends ReadonlyArray<AnyExtension>,
]
	? ExtensionFlags<
			T,
			ReplaceEntries<Acc, ExtensionOwnFlags<H> & ExtensionProvidedFlags<H> & ExtensionHookFlags<H>>
		>
	: Es extends readonly []
		? Acc
		: Acc &
				(keyof ExtensionOwnFlags<Es[number]> extends never
					? keyof ExtensionProvidedFlags<Es[number]> extends never
						? keyof ExtensionHookFlags<Es[number]> extends never
							? NoKeys
							: FlagsDef
						: FlagsDef
					: FlagsDef);

type RecursiveFlagsOf<E> = RecursiveOwnFlags<ExtensionOwnFlags<E>>;

type RecursiveExtensionFlags<
	Es extends ReadonlyArray<AnyExtension>,
	Acc = NoKeys,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? RecursiveExtensionFlags<T, ReplaceEntries<Acc, RecursiveFlagsOf<H> & ExtensionHookFlags<H>>>
	: Es extends readonly []
		? Acc
		: Acc & ExtensionFlags<Es>;

// Fold of `ExtensionProvidedFlags`: inline `.command()` children added after `.extend()` inherit them.
type ExtensionsProvidedFlags<
	Es extends ReadonlyArray<AnyExtension>,
	Acc = NoKeys,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? ExtensionsProvidedFlags<T, ReplaceEntries<Acc, ExtensionProvidedFlags<H>>>
	: Acc;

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
type TreeWithRecursiveFlags<Tree extends object, R extends FlagsDef> = keyof R extends never
	? Tree
	: TreeWithInheritedFlags<Tree, R>;

// Extension-provided Context flags reach the root's inline `.command()` children (and theirs),
// whenever they were added, like the root's own providers reach later ones. Reusable commands
// stop the walk: they parse only the Context flags they use.
type TreeWithInlineFlags<Tree extends object, F extends FlagsDef> = keyof F extends never
	? Tree
	: InlineScopeTree<Tree, F>;

type InlineScopeTree<Tree, F extends FlagsDef> = {
	[K in keyof Tree]: Tree[K] extends CommandShape<
		infer SA,
		infer SF,
		infer SC,
		infer SR,
		infer P,
		infer SE,
		true
	>
		? CommandShape<SA, MergeFlags<F, SF>, InlineScopeTree<SC, F>, SR, P, SE, true>
		: Tree[K];
};

/** The root shape that typed `run()`, `at()` and `_types` read. */
export type AppShape<
	A extends ArgsDef,
	F extends FlagsDef,
	Tree extends object,
	Result,
	S extends AnyBuilderFacts,
> = CommandShape<
	A,
	F,
	TreeWithRecursiveFlags<TreeWithInlineFlags<Tree, AppInlineFlagsOf<S>>, AppRecursiveFlagsOf<S>>,
	Result,
	Record<string, ContextValue>,
	ActionEvents<S>
>;

/** The root shape of a builder state, as `run()` and `at()` read it off their receiver. */
export type StateAppShape<State extends BuilderState> = AppShape<
	State["args"],
	State["flags"],
	State["tree"],
	State["result"],
	State["facts"]
>;

// Literal keys only: an open record's index signature names no entry to replace.
// Avoids a mapped type on closed records, which is the common case.
type LiteralKeys<T> = string extends keyof T
	? keyof { [K in keyof T as string extends K ? never : K]: 0 }
	: keyof T;

// An Extension entry that overlaps an earlier one passes preparation as a same-id
// re-registration, where the later Extension replaces the earlier, so its entries win. It also
// passes when a later registration removes one of two different Extensions; the later entry still
// wins here, though the earlier one may be what runs.
type ReplaceEntries<Base, Next> = [KeysOfAnyBranch<Base>] extends [never]
	? Next
	: [KeysOfAnyBranch<Next>] extends [never]
		? Base
		: [LiteralKeys<Base> & LiteralKeys<Next>] extends [never]
			? Base & Next
			: { [K in keyof Base as K extends LiteralKeys<Next> ? never : K]: Base[K] } & Next;

/** `readonly [id, flag names]` for each literal Extension id registered so far; see `ReplacedFlagNames`. */
type ExtensionFlagNamesOf<S extends AnyBuilderFacts> = Exclude<S["extensionFlagNames"], undefined>;

/** An Extension's literal id; `never` for a runtime-only one, which the types cannot follow. */
type ExtensionLiteralId<E> = E extends { readonly id: infer Id extends string }
	? string extends Id
		? never
		: IsUnion<Id> extends true
			? never
			: IsClosedName<Id> extends true
				? Id
				: never
	: never;

// Only a registration that certainly happens retires an id: not a conditional or open list.
type DefiniteExtensionIds<Es extends ReadonlyArray<AnyExtension>> = [
	ExtensionLiteralId<Es[number]>,
] extends [infer Ids extends string]
	? [Ids] extends [never]
		? never
		: IsStaticTuple<Es> extends true
			? Ids
			: never
	: never;

/**
 * Flag names an Extension contributes, for a later same-id registration; an open record names
 * none. Not the flags of the Contexts its hooks `.use()`: their provider still supplies them.
 */
type ContributedFlagNames<E> = keyof (ExtensionOwnFlags<E> &
	ExtensionProvidedFlags<E>) extends infer K
	? string extends K
		? never
		: K
	: never;

// Whether any Extension has registered flag names: with none there is nothing to retire.
// Asked of the entries, since `keyof` of their union with the empty record is always `never`.
type HasExtensionFlagNames<Names> = Names extends readonly [unknown, unknown] ? true : false;

// A same-id registration replaces the earlier one at runtime, so the flags only the earlier one
// contributed are gone; the later one's own come back through `ReplaceEntries`.
type ReplacedFlagNames<S extends AnyBuilderFacts, Es extends ReadonlyArray<AnyExtension>> = [
	HasExtensionFlagNames<ExtensionFlagNamesOf<S>>,
] extends [false]
	? never
	: Extract<ExtensionFlagNamesOf<S>, readonly [DefiniteExtensionIds<Es>, unknown]>[1];

type WithoutNames<Base, Names> = [Names] extends [never]
	? Base
	: { [K in keyof Base as K extends Names ? never : K]: Base[K] };

// A flat union of pairs: a nested record per `.extend()` call hits TS2589 at about 48 calls.
type RegisteredFlagNames<Names extends object, Es extends ReadonlyArray<AnyExtension>> = [
	DefiniteExtensionIds<Es>,
] extends [never]
	? Names
	: | Exclude<Names, readonly [DefiniteExtensionIds<Es>, unknown]>
		| (Es[number] extends infer E
				? E extends unknown
					? [ExtensionLiteralId<E>] extends [never]
						? never
						: readonly [ExtensionLiteralId<E>, ContributedFlagNames<E>]
					: never
				: never);

// Extension commands join the tree like `.add()`: a colliding command is a definition error.
// Resolving with `infer R` keeps a chain of `.extend()` calls from deferring one nested tree per
// call (TS2589 at about 90 calls).
type ExtensionCommandTree<
	Tree,
	Es extends ReadonlyArray<AnyExtension>,
	ExtensionCommandSpellings extends string,
> =
	// A spelling TypeScript can't see may be a same-id re-registration replacing an earlier
	// Extension's command (runtime dedupes by id; the types don't track ids), so earlier
	// Extension commands and this call's open up. App commands stay: no Extension replaces them.
	string extends ExtensionsCommandSpellings<Es>
		? ([ExtensionCommandSpellings] extends [never]
				? Tree
				: { [K in keyof Tree]: K extends ExtensionCommandSpellings ? CommandShape : Tree[K] }) &
				Record<string, CommandShape> extends infer R extends object
			? R
			: never
		: ReplaceEntries<
					Tree,
					// An app command an Extension collides with only survives preparation unreplaced.
					WithoutNames<
						DefinitionsTree<ExtensionCommands<Es>>,
						Exclude<LiteralKeys<Tree>, ExtensionCommandSpellings>
					>
			  > extends infer R extends object
			? R
			: never;

/** Builder types beyond `Crust`'s own parameters: Context obligations, Extension contributions, output. */
export type BuilderFacts<
	Demands extends ContextMap = NoKeys,
	RecipeDeps extends ContextMap = NoKeys,
	Providers extends Record<string, ContextValue> = NoKeys,
	ActionDeps extends ContextMap = NoKeys,
	// Root command spellings with precise tree entries contributed by Extensions. Only `.extend()`
	// reads it (ExtensionCommandsOf); other steps pass it through unread, `undefined` included.
	ExtensionCommandSpellings extends string | undefined = never,
	RecursiveFlags extends FlagsDef = NoKeys,
	// The `.output()` schema and the action's awaited return, each checked against the other.
	Output extends OutputState | undefined = InitialOutputState,
	// Extension-provided Context flags registered so far; see `TreeWithInlineFlags`.
	InlineFlags extends FlagsDef = NoKeys,
	// `readonly [id, flag names]` per literal Extension id registered; see `ReplacedFlagNames`.
	ExtensionFlagNames extends object = NoKeys,
> = {
	readonly extensionFlagNames: ExtensionFlagNames;
	readonly output: Output;
	readonly actionDeps: ActionDeps;
	readonly extensionCommands: ExtensionCommandSpellings;
	readonly recursiveFlags: RecursiveFlags;
	readonly inlineFlags: InlineFlags;
	readonly demands: Demands;
	readonly recipeDeps: RecipeDeps;
	readonly providers: Providers;
};

// Explicit `| undefined`: mapped types over these members (e.g. `Omit`) keep it under exactOptionalPropertyTypes.
export type AnyBuilderFacts = {
	readonly output?: OutputState | undefined;
	readonly actionDeps?: ContextMap | undefined;
	readonly extensionCommands?: string | undefined;
	readonly recursiveFlags?: FlagsDef | undefined;
	readonly inlineFlags?: FlagsDef | undefined;
	readonly extensionFlagNames?: object | undefined;
	readonly demands: ContextMap;
	readonly recipeDeps?: ContextMap | undefined;
	readonly providers?: Record<string, ContextValue> | undefined;
};

// Indexed access, not `infer`: an erased state's `any` facts must yield `any`,
// not `object | {}`. A builder whose action returns `never` misses the variance shortcut (`any`
// is not assignable to `never`), and the structural fallback compares these contravariant proof slots.
// `Exclude`, not `NonNullable`: its `& {}` hit TS2589 on long `.add()` chains.
export type RecipeDepsOf<S extends AnyBuilderFacts> = Exclude<S["recipeDeps"], undefined>;

export type ProvidersOf<S extends AnyBuilderFacts> = Exclude<S["providers"], undefined>;

/** Obligations of this node's stored action, never inherited by descendants. */
export type ActionDepsOf<S extends AnyBuilderFacts> = Exclude<S["actionDeps"], undefined>;

// Not `Exclude`: distributing over this union, which grows with each `.extend()`, cost +6% on a
// 200-call chain. A state without the member (explicit type arguments) opens every entry.
type ExtensionCommandsOf<S extends AnyBuilderFacts> = [S["extensionCommands"]] extends [
	infer E extends string,
]
	? E
	: string;

/** Recursive Extension flags registered so far; see `TreeWithRecursiveFlags`. */
type AppRecursiveFlagsOf<S extends AnyBuilderFacts> = Exclude<S["recursiveFlags"], undefined>;

/**
 * `schema` is the `.output()` schema; `actionReturn` holds the action's {@link ActionCompletion}
 * (`undefined` before any `.action()`), kept apart from the result the schema produces.
 */
type OutputState = {
	readonly schema: OutputSchema | undefined;
	readonly actionReturn: AnyActionCompletion | undefined;
};

// `actionReturn` stays open (no action, or any) so a builder annotated with the default state,
// such as `CommandDefinitionBuilder<F, A>`, still accepts one after `.action()`.
type InitialOutputState = {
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

/**
 * What the action may return: anything, or the `.output()` schema's input (possibly awaited,
 * or the `return` value of an `async function*`).
 */
export type ActionReturn<S extends AnyBuilderFacts> = [OutputSchemaOf<S>] extends [never]
	? unknown
	: | InferInput<OutputSchemaOf<S>>
		| PromiseLike<InferInput<OutputSchemaOf<S>>>
		| AsyncGenerator<unknown, InferInput<OutputSchemaOf<S>>>;

/**
 * The values an async generator action yields; `undefined` for any other (or no) action. Erased
 * builder states (`AnyCrust`, whose `output` is optional, and states whose action return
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
 * `.output()` schema's output, awaited too because the invocation resolves any promise the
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
// completed result (awaited, or an async generator's `return`), as `.output()` after `.action()`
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

// `.output()` after `.action()` checks the action's result against the new schema;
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
 * The result after `.output(schema)`: the schema's awaited output. A declaration validates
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

/** Extension-provided Context flags registered so far; see `TreeWithInlineFlags`. */
type AppInlineFlagsOf<S extends AnyBuilderFacts> = Exclude<S["inlineFlags"], undefined>;

export type AfterFlags<State extends BuilderState, F extends FlagsDef> = Crust<
	State["flags"] & F,
	State["args"],
	State["ctx"],
	State["tree"],
	State["ctxFlags"],
	State["facts"],
	State["result"],
	State["meta"],
	State["caps"]
>;

export type AfterUse<
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	CtxFlags extends FlagsDef,
	Facts extends AnyBuilderFacts,
	Result,
	Us extends ReadonlyArray<UseSource>,
	Meta extends RootCommandMeta | undefined,
> = Crust<
	Flags & UsedContextFlags<Us>,
	A,
	MergeContext<Ctx, UsedContexts<Us>>,
	Tree,
	CtxFlags & UsedContextFlags<Us>,
	BuilderFacts<
		Facts["demands"],
		MergeContext<RecipeDepsOf<Facts>, UsedContexts<Us>>,
		ProvidersOf<Facts>,
		ActionDepsOf<Facts>,
		Facts["extensionCommands"],
		AppRecursiveFlagsOf<Facts>,
		Facts["output"],
		AppInlineFlagsOf<Facts>,
		ExtensionFlagNamesOf<Facts>
	>,
	Result,
	Meta,
	"recipe"
>;

export type AfterProvide<
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	CtxFlags extends FlagsDef,
	Facts extends AnyBuilderFacts,
	Result,
	Cs extends ReadonlyArray<AnyContextInstance>,
	Meta extends RootCommandMeta | undefined,
	Caps extends "app" | "recipe",
> = Crust<
	Flags & ContextsOwnedFlags<Cs>,
	A,
	MergeProviders<Ctx, ContextsOutput<Cs>>,
	Tree,
	CtxFlags & ContextsOwnedFlags<Cs>,
	BuilderFacts<
		Facts["demands"],
		RecipeDepsOf<Facts>,
		MergeProviders<ProvidersOf<Facts>, ContextsOutput<Cs>>,
		ActionDepsOf<Facts>,
		Facts["extensionCommands"],
		AppRecursiveFlagsOf<Facts>,
		Facts["output"],
		AppInlineFlagsOf<Facts>,
		ExtensionFlagNamesOf<Facts>
	>,
	Result,
	Meta,
	Caps
>;

export type AfterAction<
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	CtxFlags extends FlagsDef,
	Facts extends AnyBuilderFacts,
	R,
	Meta extends RootCommandMeta | undefined,
	Caps extends "app" | "recipe",
> = Crust<
	Flags,
	A,
	Ctx,
	Tree,
	CtxFlags,
	BuilderFacts<
		Facts["demands"],
		RecipeDepsOf<Facts>,
		ProvidersOf<Facts>,
		Ctx,
		Facts["extensionCommands"],
		AppRecursiveFlagsOf<Facts>,
		{
			readonly schema: OutputStateOf<Facts>["schema"];
			readonly actionReturn: ActionCompletion<R>;
		},
		AppInlineFlagsOf<Facts>,
		ExtensionFlagNamesOf<Facts>
	>,
	ActionResult<Facts, R>,
	Meta,
	Caps
>;

export type AfterOutput<
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	CtxFlags extends FlagsDef,
	Facts extends AnyBuilderFacts,
	S extends OutputSchema,
	Meta extends RootCommandMeta | undefined,
	Caps extends "app" | "recipe",
> = Crust<
	Flags,
	A,
	Ctx,
	Tree,
	CtxFlags,
	BuilderFacts<
		Facts["demands"],
		RecipeDepsOf<Facts>,
		ProvidersOf<Facts>,
		ActionDepsOf<Facts>,
		Facts["extensionCommands"],
		AppRecursiveFlagsOf<Facts>,
		{ readonly schema: S; readonly actionReturn: ActionReturnOf<Facts> },
		AppInlineFlagsOf<Facts>,
		ExtensionFlagNamesOf<Facts>
	>,
	OutputResult<ActionReturnOf<Facts>, S>,
	Meta,
	Caps
>;

// An Extension every check of `ExtendValidation` passes: it provides no Context, adds no command,
// its hooks and setup use none, and the root has the metadata it requires. `help()` and
// `version()` are such; the keys are counted, since an empty record extends any record.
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

type IsSimpleExtTuple<
	Es extends ReadonlyArray<AnyExtension>,
	Defined extends RootMetaKey,
> = Es extends readonly [infer First, ...infer Rest extends ReadonlyArray<AnyExtension>]
	? IsSimpleExtMember<First, Defined> extends true
		? [Rest] extends [readonly []]
			? true
			: [IsSimpleExtMember<Rest[number], Defined>] extends [true]
				? true
				: false
		: false
	: Es extends readonly []
		? true
		: [IsSimpleExtMember<Es[number], Defined>] extends [true]
			? true
			: false;

/**
 * What `.extend(...extensions)` intersects with its argument: `unknown` when every Extension is
 * one no check can fail for, and the per-Extension checks otherwise.
 */
export type ExtendValidation<
	Es extends ReadonlyArray<AnyExtension>,
	Ctx extends ContextMap,
	Tree extends object,
	Facts extends AnyBuilderFacts,
	Meta extends RootCommandMeta | undefined,
> =
	IsSimpleExtTuple<Es, DefinedRootMetaKeys<Meta>> extends true
		? unknown
		: {
				[I in keyof Es]: ValidateDeclaredDeps<
					MergeProviders<Ctx, ExtensionsProvidesOutput<Es>>,
					Es
				>[I] &
					DeclaredDependencyValuesBrand<
						Facts["demands"],
						MergeProviders<Ctx, ExtensionsProvidesOutput<Es>>
					> &
					DescendantValuesBrand<Tree, ExtensionDemandValues<Es>> &
					DefinitionDescendantValuesBrand<
						ExtensionCommands<Es>,
						Facts["demands"] & ExtensionDemandValues<Es>
					> &
					ExtensionCheckAt<ValidateExtensionProvides<Es, Ctx>, I> &
					// Checked here, not in the constraint, so a missing key gets a readable brand.
					MissingRootMetaBrand<Es[I], DefinedRootMetaKeys<Meta>>;
			};

// Own flags of a simple Extension tuple (no providers, no hook flags).
type SimpleExtensionFlags<
	Es extends ReadonlyArray<AnyExtension>,
	Acc = NoKeys,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? SimpleExtensionFlags<T, ReplaceEntries<Acc, ExtensionOwnFlags<H>>>
	: Es extends readonly []
		? Acc
		: Acc & (keyof ExtensionOwnFlags<Es[number]> extends never ? NoKeys : FlagsDef);

type SimpleRecursiveExtensionFlags<
	Es extends ReadonlyArray<AnyExtension>,
	Acc = NoKeys,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? SimpleRecursiveExtensionFlags<T, ReplaceEntries<Acc, RecursiveFlagsOf<H>>>
	: Es extends readonly []
		? Acc
		: Acc & SimpleExtensionFlags<Es>;

export type AfterExtend<
	Flags extends FlagsDef,
	A extends ArgsDef,
	Ctx extends ContextMap,
	Tree extends object,
	CtxFlags extends FlagsDef,
	Facts extends AnyBuilderFacts,
	Result,
	Es extends ReadonlyArray<AnyExtension>,
	Meta extends RootCommandMeta | undefined,
	Caps extends "app" | "recipe",
> =
	IsSimpleExtTuple<Es, RootMetaKey> extends true
		? [HasExtensionFlagNames<ExtensionFlagNamesOf<Facts>>] extends [false]
			? Crust<
					ReplaceEntries<Flags, SimpleExtensionFlags<Es>>,
					A,
					Ctx,
					Tree,
					CtxFlags,
					BuilderFacts<
						Facts["demands"],
						RecipeDepsOf<Facts>,
						ProvidersOf<Facts>,
						ActionDepsOf<Facts>,
						Facts["extensionCommands"],
						ReplaceEntries<AppRecursiveFlagsOf<Facts>, SimpleRecursiveExtensionFlags<Es>>,
						Facts["output"],
						AppInlineFlagsOf<Facts>,
						RegisteredFlagNames<ExtensionFlagNamesOf<Facts>, Es>
					>,
					Result,
					Meta,
					Caps
				>
			: Crust<
					ReplaceEntries<
						WithoutNames<Flags, ReplacedFlagNames<Facts, Es>>,
						SimpleExtensionFlags<Es>
					>,
					A,
					Ctx,
					Tree,
					WithoutNames<CtxFlags, ReplacedFlagNames<Facts, Es>>,
					BuilderFacts<
						Facts["demands"],
						RecipeDepsOf<Facts>,
						ProvidersOf<Facts>,
						ActionDepsOf<Facts>,
						Facts["extensionCommands"],
						ReplaceEntries<
							WithoutNames<AppRecursiveFlagsOf<Facts>, ReplacedFlagNames<Facts, Es>>,
							SimpleRecursiveExtensionFlags<Es>
						>,
						Facts["output"],
						WithoutNames<AppInlineFlagsOf<Facts>, ReplacedFlagNames<Facts, Es>>,
						RegisteredFlagNames<ExtensionFlagNamesOf<Facts>, Es>
					>,
					Result,
					Meta,
					Caps
				>
		: Crust<
				// Not `MergeFlags`: re-instantiating an alias revisits its type arguments, so a chain of
				// `.extend()` calls would nest one `MergeFlags<…>` level per call (TS2589 at about 100 calls).
				// `ReplaceEntries` is a conditional, resolved at each call.
				ReplaceEntries<WithoutNames<Flags, ReplacedFlagNames<Facts, Es>>, ExtensionFlags<Es>>,
				A,
				MergeProviders<Ctx, ExtensionsProvidesOutput<Es>>,
				ExtensionCommandTree<Tree, Es, ExtensionCommandsOf<Facts>>,
				ReplaceEntries<
					WithoutNames<CtxFlags, ReplacedFlagNames<Facts, Es>>,
					ExtensionsProvidedFlags<Es>
				>,
				BuilderFacts<
					Facts["demands"] & ExtensionDemandValues<Es>,
					RecipeDepsOf<Facts>,
					MergeProviders<ProvidersOf<Facts>, ExtensionsProvidesOutput<Es>>,
					ActionDepsOf<Facts>,
					// An open call adds no precise entries (see ExtensionCommandTree).
					// Not a spelling an app command holds: the Extension's entry never joined the tree.
					| ExtensionCommandsOf<Facts>
					| Exclude<
							KnownSpellings<ExtensionsCommandSpellings<Es>>,
							Exclude<LiteralKeys<Tree>, ExtensionCommandsOf<Facts>>
					  >,
					ReplaceEntries<
						WithoutNames<AppRecursiveFlagsOf<Facts>, ReplacedFlagNames<Facts, Es>>,
						RecursiveExtensionFlags<Es>
					>,
					Facts["output"],
					ReplaceEntries<
						WithoutNames<AppInlineFlagsOf<Facts>, ReplacedFlagNames<Facts, Es>>,
						ExtensionsProvidedFlags<Es>
					>,
					RegisteredFlagNames<ExtensionFlagNamesOf<Facts>, Es>
				>,
				Result,
				Meta,
				Caps
			>;

// The shape of an inline `.command()`'s recipe result, read from the builder's state: what
// `InlineShape<ShapeOfBuilder<B>, CF>` gives, without first assembling `_recipeTypes.shape`
// to take it apart again. Keep the two in step.
type DirectInlineShape<B, CF extends FlagsDef> = [B] extends [never]
	? // A recipe that only throws: rare, so it takes the long way.
		InlineShape<ShapeOfBuilder<never>, CF>
	: B extends {
				readonly _state: {
					readonly args: infer SA extends ArgsDef;
					readonly flags: infer SF extends FlagsDef;
					readonly tree: infer SC extends object;
					readonly result: infer SR;
					readonly facts: infer F extends AnyBuilderFacts;
				};
		  }
		? CommandShape<
				SA,
				keyof CF extends never ? SF : MergeFlags<CF, SF>,
				SC,
				SR,
				ProvidersOf<F>,
				ActionEvents<F>,
				true
			>
		: InlineShape<ShapeOfBuilder<B>, CF>;

/**
 * The tree entry an inline `.command(name, …)` adds: `DefinitionsTree` of its one definition,
 * built directly when the name and aliases are literals, which is the usual call.
 */
export type InlineEntryTree<
	N extends string,
	Al extends ReadonlyArray<string>,
	B,
	CF extends FlagsDef,
> = [Al] extends [readonly []]
	? IsUnion<N> extends true
		? DefinitionsTree<readonly [CommandDefinition<N, Al, ShapeOfBuilder<B>>], CF>
		: IsClosedName<N> extends true
			? { [K in N]: DirectInlineShape<B, CF> }
			: DefinitionsTree<readonly [CommandDefinition<N, Al, ShapeOfBuilder<B>>], CF>
	: IsUnion<N> extends true
		? DefinitionsTree<readonly [CommandDefinition<N, Al, ShapeOfBuilder<B>>], CF>
		: IsClosedName<N | Al[number]> extends true
			? { [K in N | Al[number]]: DirectInlineShape<B, CF> }
			: DefinitionsTree<readonly [CommandDefinition<N, Al, ShapeOfBuilder<B>>], CF>;

/**
 * The facts after an inline `.command()`: only a recipe records what its children depend on,
 * and `AddedFacts` reads a definition's dependencies, never its shape.
 */
export type AddedInlineFacts<State extends BuilderState, B> = State["caps"] extends "recipe"
	? AddedFacts<
			State,
			readonly [CommandDefinition<string, readonly [], CommandShape, DepsOfBuilder<B>>]
		>
	: State["facts"];

export type AfterAdd<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	// Context-owned flags the added commands inherit: inline `.command()` children only.
	Inherited extends FlagsDef | false = false,
> = Crust<
	State["flags"],
	State["args"],
	State["ctx"],
	State["tree"] & DefinitionsTree<Ds, Inherited>,
	State["ctxFlags"],
	AddedFacts<State, Ds>,
	State["result"],
	State["meta"],
	State["caps"]
>;

// Only a recipe forwards its definitions' demands; an app's facts pass through unchanged.
export type AddedFacts<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
> = State["caps"] extends "recipe"
	? BuilderFacts<
			State["facts"]["demands"],
			AddedRecipeDeps<State, Ds>,
			ProvidersOf<State["facts"]>,
			ActionDepsOf<State["facts"]>,
			State["facts"]["extensionCommands"],
			AppRecursiveFlagsOf<State["facts"]>,
			State["facts"]["output"],
			AppInlineFlagsOf<State["facts"]>,
			ExtensionFlagNamesOf<State["facts"]>
		>
	: State["facts"];

// A definition demands its recipe's `.use()` Contexts and its children's demands that its own
// Contexts don't cover; the command that adds it checks them all (only the root reports them
// missing). Forwarding parses no flags: those stay on the commands that `.use()` the Context.
type AddedRecipeDeps<
	State extends BuilderState,
	Ds extends ReadonlyArray<unknown>,
> = State["caps"] extends "recipe"
	? [Ds[number]] extends [never]
		? RecipeDepsOf<State["facts"]>
		: DeclaredDepsOf<Ds[number]> extends infer D extends ContextMap
			? keyof D extends never
				? RecipeDepsOf<State["facts"]>
				: MergeContext<
						RecipeDepsOf<State["facts"]>,
						keyof D & keyof State["ctx"] extends never ? D : Omit<D, keyof State["ctx"]>
					>
			: never
	: RecipeDepsOf<State["facts"]>;

type ExtensionHookDemand<E> = E extends AnyExtension
	? DefiningOf<E> extends { readonly _hookDeps?: infer HookDeps }
		? (deps: NonNullable<HookDeps>) => void
		: never
	: never;

// Intersect hook demands before an empty branch can erase another branch's keys.
type ExtensionDemandValues<Es extends ReadonlyArray<AnyExtension>> =
	ExtensionHookDemand<Es[number]> extends (deps: infer D extends ContextMap) => void ? D : NoKeys;

// Conditional recipes retain every provider and child branch, including beside an empty branch.
// A passing branch is `never`, not `unknown`, so it cannot absorb a failing sibling in the union.
type DescendantShapeValuesBrand<S, Deps> = S extends CommandShape
	? FailingBrand<
			DeclaredDependencyValuesBrand<Deps, NonNullable<S[typeof commandProviders]>> &
				DescendantValuesBrand<S["children"], Deps>
		>
	: never;

type FailingBrand<B> = unknown extends B ? never : B;

type DescendantValuesBrand<Tree, Deps> = keyof Deps extends never
	? unknown
	: UnionToIntersection<
			Tree extends unknown
				? keyof Tree extends never
					? never
					: { [K in keyof Tree]: DescendantShapeValuesBrand<Tree[K], Deps> }[keyof Tree]
				: never
		>;

export type DefinitionDescendantValuesBrand<
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	Deps,
	// Guard first: alias arguments are instantiated eagerly, even on the `unknown` branch.
> = keyof Deps extends never ? unknown : DescendantValuesBrand<DefinitionsTree<Ds>, Deps>;

// Inline recipes validate demands after return-type inference, like sealed definitions.
// Descendant checks constrain the recipe itself: a return intersection can lose conditional branches.
type ValidateInlineCommandDeps<State extends BuilderState, N extends string, B> = [
	RecipeDepsKeys<B>,
] extends [never]
	? unknown
	: MissingDeclaredDependencyBrand<
			{ readonly name: N; readonly _deps?: DepsOfBuilder<B> },
			KnownDepsAt<State>
		> &
			DeclaredDependencyValuesBrand<DepsOfBuilder<B>, State["ctx"]>;

// Keys of every branch of a conditional recipe (`B` may arrive as one `NoInfer` of the union, which does not
// distribute): a recipe that `.use()`s nothing has nothing to check.
type RecipeDepsKeys<B> = B extends {
	readonly _state: {
		readonly facts: {
			readonly recipeDeps?: infer Deps;
		};
	};
}
	? KeysOfAnyBranch<Exclude<Deps, undefined>>
	: B extends { readonly _recipeTypes: { readonly deps: infer Deps } }
		? KeysOfAnyBranch<Deps>
		: never;

// Definitions that declare no dependency have nothing to brand: skip the per-definition tuple.
// Takes the whole state, not `KnownDepsAt<State>`: alias arguments are instantiated eagerly.
export type ValidateAddedDeps<
	State extends BuilderState,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
> =
	// One `any` definition makes the whole union `any`, which shows no keys: check each slot then.
	IsAny<Ds[number]> extends true
		? ValidateDeclaredDeps<State["ctx"], Ds, KnownDepsAt<State>>
		: [AddedDepsKeys<Ds[number]>] extends [never]
			? unknown
			: ValidateDeclaredDeps<State["ctx"], Ds, KnownDepsAt<State>>;

// Read off the definition directly, per definition: `DeclaredDepsOf` also unwraps Extensions and `any`.
type AddedDepsKeys<D> = D extends {
	readonly [commandDefinitionInternal]: { readonly _deps?: infer Deps };
}
	? KeysOfAnyBranch<Exclude<Deps, undefined>>
	: never;

/** A recipe forwards the demands it can't meet (see `AddedRecipeDeps`); the root reports them. */
type KnownDepsAt<State extends BuilderState> = State["caps"] extends "recipe"
	? string
	: keyof State["ctx"] & string;

// An inline child's builder: it parses the Context-owned flags its parent has at the call site,
// and the recursive Extension flags registered so far, which every command parses. Its facts
// carry those on, so its own inline children see them too; readers still apply them to every
// stored shape (see `AppShape`), which also covers commands added before `.extend()`.
type InlineCommandBuilder<State extends BuilderState> = Crust<
	State["ctxFlags"] & AppRecursiveFlagsOf<State["facts"]>,
	[],
	State["ctx"],
	NoKeys,
	State["ctxFlags"],
	BuilderFacts<NoKeys, NoKeys, NoKeys, NoKeys, never, AppRecursiveFlagsOf<State["facts"]>>,
	void,
	NoKeys,
	"recipe"
>;

export type InlineCommandRecipe<State extends BuilderState, N extends string, B> = ((
	command: InlineCommandBuilder<State>,
) => B & ValidateInlineCommandDeps<State, N, NoInfer<B>>) &
	// Guard first, as in DefinitionDescendantValuesBrand: the child's shape is built eagerly otherwise.
	NoInfer<
		keyof State["facts"]["demands"] extends never
			? unknown
			: DescendantValuesBrand<{ child: ShapeOfBuilder<B> }, State["facts"]["demands"]>
	>;

// A generic method that names any class parameter is instantiated through a composite
// class+method mapper, which re-instantiates every object-valued argument on each call
// (O(n^2) over an `.add()` chain). Signatures that read all state off an inferred `this`
// name no class parameter and resolve it by property lookup instead. `State` is inferred from
// the receiver's properties, so a generic or polymorphic-`this` receiver resolves through its
// constraint. Cost: the state is now structural, so formerly phantom parameters (Facts) take
// part in assignability.
// The constraint is `any` on purpose: checking an inferred receiver against a structural
// constraint relates (and normalizes) its whole tree intersection on every call, O(n^2).
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the keys are `Crust`'s own state keys, and the members are `any` because a typed constraint is related against every inferred receiver, quadratic over a chain.
export type BuilderState = {
	// oxlint-disable-next-line typescript/no-explicit-any -- a typed constraint is related against every inferred receiver, quadratic over a chain, and `unknown` members cannot be indexed (`State["facts"]["demands"]`).
	readonly [K in keyof Crust["_state"]]: any;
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
} & { readonly [K in keyof Crust["_state"]]: never };

/** The builder of a state, such as the one a `.group()` block's last call left. */
export type BuilderFromState<
	State extends BuilderState,
	Caps extends "app" | "recipe" = State["caps"],
> = Crust<
	State["flags"],
	State["args"],
	State["ctx"],
	State["tree"],
	State["ctxFlags"],
	State["facts"],
	State["result"],
	State["meta"],
	Caps
>;

export type DefinedRootMetaKeys<Meta extends RootCommandMeta | undefined> = {
	// Not `Required<…>`: under `exactOptionalPropertyTypes` it keeps a declared `| undefined`.
	[K in RootMetaKey]: [Meta] extends [{ [P in K]-?: Exclude<RootCommandMeta[P], undefined> }]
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
	? `Extension requires root metadata "${K}"; pass it to new Crust(name, { ${K} })`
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
