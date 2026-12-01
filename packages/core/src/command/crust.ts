import type { InferInput, InferOutput, StandardSchema } from "@crustjs/utils/schema";

import { validateContextAvailability, definingOf } from "../api/context.ts";
import type {
	AnyContextFactory,
	ContextBag,
	AnyContextInstance,
	ContextValue,
	ContextMap,
	ContextsOutput,
	ContextsOwnedFlags,
	ContextUseFlags,
	DefiningOf,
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
import { CrustError, featureLeftOut } from "../errors.ts";
import type { OutputDeclaration, OutputSchema } from "../parsing/schema.ts";
import { flagRecordEntries, isBareToken, normalizeArg } from "../parsing/spellings.ts";
import { validateCommandSections } from "../sections.ts";
import type {
	ArgsDef,
	CommandExtras,
	CommandMeta,
	CommandSectionInput,
	FlagsDef,
	InferArgs,
	InferFlags,
	ExecuteOptions,
	InvocationIO,
	InvocationOptions,
	MergeContext,
	MergeFlags,
	MergeProviders,
	RunInputPayload,
	NoKeys,
} from "../types.ts";
import type { AppendArgsErrors, AttachedArgs } from "../validation/args.brands.ts";
import type {
	AttachedCommandSpellings,
	AliasesOf,
	CommandDefinitionSpellings,
	ExtensionCommandDefs,
	ExtensionsCommandSpellings,
	LocalCommandConfigBrand,
} from "../validation/commands.brands.ts";
import type {
	DeclaredDepsOf,
	KnownContextInstances,
	MissingDeclaredDependencyBrand,
	DeclaredDependencyValuesBrand,
	ValidateContextDeps,
	ValidateContextNames,
	ValidateDeclaredDeps,
	ValidateExtensionProvides,
} from "../validation/contexts.brands.ts";
import type {
	RecursiveOwnFlags,
	ExtensionFlagDefsOf,
	FlagRecordErrors,
	FlagsInput,
	DefinedFlags,
} from "../validation/flags.brands.ts";
import type {
	IsAny,
	IsClosedName,
	IsStaticTuple,
	IsUnion,
	KeysOfAnyBranch,
	KnownSpellings,
	UnionToIntersection,
} from "../validation/shared.ts";
import {
	executeInvocation,
	prepareInvocation,
	resolveTypedPath,
	runInvocation,
} from "./invocation.ts";
import {
	cloneCommandNode,
	cloneFlagRegistry,
	commandDefinitionInternal,
	createCommandNode,
	childEntriesOf,
	declaredContextNames,
	demandedFactories,
	installContextFlags,
	registerFlag,
} from "./node.ts";
import type { AddedChild, CommandAction, CommandNode, ExtensionRegistration } from "./node.ts";
import { CORE_COMMAND_KEYS, extraEntries, snapshotCommand } from "./snapshot.ts";
import type { CommandGroup, CommandSnapshot } from "./snapshot.ts";
import type {
	CheckedRunInput,
	CommandHandle,
	CommandShape,
	CommandShapeAt,
	CommandTree,
	CompatibleRunInput,
	KnownCommandPath,
	OmittableRunInput,
	RunInput,
	ShapeEvent,
	ShapeRunOutcome,
	RunWithoutInputThis,
	commandProviders,
} from "./typed-run.ts";

// ────────────────────────────────────────────────────────────────────────────
// CrustCommandContext — Runtime context for lifecycle hooks
// ────────────────────────────────────────────────────────────────────────────

/**
 * The runtime context object passed to the Command Action defined with
 * `.action()`.
 *
 * Generic parameters:
 * - `A` — positional argument definitions tuple
 * - `F` — the effective (Context-owned + local merged) flag definitions
 */
export interface CrustCommandContext<
	A extends ArgsDef = ArgsDef,
	F extends FlagsDef = FlagsDef,
	Ctx extends ContextMap = NoKeys,
> extends InvocationIO {
	/** Resolved positional arguments, keyed by arg name */
	args: InferArgs<A>;
	/** Resolved flags, keyed by flag name */
	flags: InferFlags<F>;
	/** Lazy Context values available on this command path. */
	ctx: ContextBag<Ctx>;
	/**
	 * Aborted when the caller cancels the invocation (`execute({ signal })`,
	 * `run(path, input, { signal })`, the first `SIGINT` or `SIGTERM` under `execute()`, or a
	 * write to stdout after its reader went away); when a signal or a closed stdout cancelled it,
	 * `signal.reason.cause` is `"SIGINT"`, `"SIGTERM"`, or `"SIGPIPE"`. See `ExecuteOptions` for how the abort maps
	 * to the exit code.
	 */
	signal: AbortSignal;
	/** Readonly, serializable snapshot of the resolved command */
	command: CommandSnapshot;
	/** Readonly snapshot of the application root, including Extension contributions */
	rootCommand: CommandSnapshot;
	/**
	 * Set the invocation's integer exit code for when the action completes; the action carries on and the
	 * last call wins; anything but an integer throws. To stop, `return` or `throw`. A throw exits `1`, or
	 * with the thrown value's non-zero integer `exitCode`.
	 */
	exitCode: (code: number) => void;
	/**
	 * Run a command of this application by path, as `app.run(path, input, options)` does: a fresh
	 * invocation with its own Contexts, Extension hooks, and captured output, which resolves to its
	 * outcome and never throws. Untyped, because a command is defined before its application.
	 * It is cancelled with this invocation unless `options.signal` is given.
	 *
	 * @param path - Canonical names below the root, as for `app.run()` (`[]` selects the root)
	 *
	 * @example
	 * ```ts
	 * const outcome = await runCommand(["db", "migrate"], { flags: { to: 3 } });
	 * if (outcome.status === "failed") throw outcome.error;
	 * ```
	 */
	runCommand: (
		path: ReadonlyArray<string>,
		input?: RunInputPayload,
		options?: InvocationOptions,
	) => Promise<ShapeRunOutcome<CommandShape>>;
}

// ────────────────────────────────────────────────────────────────────────────
// Reusable command definitions
// ────────────────────────────────────────────────────────────────────────────

/** Static configuration for a reusable command definition. */
export interface CommandConfig extends Omit<CommandMeta, "name" | "sections" | "version"> {
	/** Plain-text sections rendered after built-in command documentation. */
	readonly sections?: ReadonlyArray<CommandSectionInput> | undefined;
}

/** Static metadata accepted by the root command constructor, including keys packages add through {@link CommandExtras}. */
export interface RootCommandMeta
	extends Pick<CommandMeta, "description" | "version" | "usage" | "examples">, CommandExtras {
	/** Plain-text sections rendered after built-in command documentation. */
	readonly sections?: ReadonlyArray<CommandSectionInput> | undefined;
}

/**
 * A builder in any state, root or recipe: what the builder methods' implementations return, whose
 * overloads state each result.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the erased builder is the builder of `BuilderState`, whose members are `any` so that an inferred receiver is never related against a typed constraint.
type AnyBuilder = BuilderFromState<BuilderState>;

/**
 * What a command recipe must return: a recipe builder, which carries the shape and dependency
 * evidence `defineCommand` and `.command()` read from it. The class itself, not its fields: a
 * record spread from the builder (whose private members it lacks) could pair the untouched
 * builder's types with another builder's node. "recipe" rules out a root application; the rest
 * of the state is erased (see `BuilderState`).
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the erased builder is the builder of `BuilderState`, whose members are `any` so that an inferred receiver is never related against a typed constraint.
export type CommandRecipeResult = BuilderFromState<BuilderState, "recipe">;

// Sealed recipes build local types; .add checks the completed shape against
// call-site Context flags. Checked attachment carries destination validation into the recipe.
type CommandRecipe<Builder extends CommandRecipeResult = CommandRecipeResult> = (
	command: CommandDefinitionBuilder<NoKeys, []>,
) => Builder;

interface CommandDefinitionInternal {
	readonly name: string;
	readonly recipe: (command: CommandDefinitionBuilder<NoKeys, []>) => CommandRecipeResult;
	readonly meta: Omit<CommandMeta, "name">;
	/** Defined with `.command()`: it sees the parent's Contexts in `ctx`, so it parses their flags too. */
	readonly inline?: true;
}

type CommandInputShape<S extends CommandShape> = {
	readonly args: S["args"];
	readonly flags: S["flags"];
	readonly providers: S[typeof commandProviders];
	readonly children: {
		[K in keyof S["children"]]: S["children"][K] extends CommandShape
			? CommandInputShape<S["children"][K]>
			: never;
	};
};

export interface CommandDefinition<
	Name extends string = string,
	Aliases extends ReadonlyArray<string> = ReadonlyArray<string>,
	Shape extends CommandShape = CommandShape,
	Deps extends ContextMap = NoKeys,
> {
	/** The subcommand name this definition is added under */
	readonly name: Name;
	/** The same definition under a different name, without its aliases, which name the original. */
	as<const N extends string>(name: N): CommandDefinition<N, readonly [], Shape, Deps>;
	/** @internal */
	readonly [commandDefinitionInternal]: CommandDefinitionInternal & {
		readonly _aliases?: Aliases;
		readonly _shape?: Shape;
		readonly _deps?: Deps;
		readonly proof?: [Shape] extends [never]
			? unknown
			: string extends keyof Shape["flags"] | keyof Deps
				? unknown
				: (state: [CommandInputShape<Shape>, Deps]) => void;
	};
}

/**
 * Any command definition, whatever its name, aliases, input shape, and Context dependencies:
 * the type to hold or pass definitions without reading their types. It claims only what every
 * definition carries at run time, its `name` and definition data.
 */
export interface AnyCommandDefinition {
	readonly name: string;
	/** @internal */
	readonly [commandDefinitionInternal]: CommandDefinitionInternal;
}

/** @internal */
export type CommandDefinitionData<D> = D extends {
	readonly [commandDefinitionInternal]: infer Data;
}
	? Data
	: D;

/**
 * Sibling spellings keyed by children-list head. The next `.add()` on that head
 * takes (removes) the set before extending it, so only one builder ever mutates
 * a given set; any other builder sharing the head rebuilds its own.
 */
const spellingIndexes = new WeakMap<AddedChild, Set<string>>();

function takeSpellingIndex(node: CommandNode): Set<string> {
	const head = node.addedChildren;
	if (head !== undefined) {
		const owned = spellingIndexes.get(head);
		if (owned !== undefined) {
			spellingIndexes.delete(head);
			return owned;
		}
	}
	const index = new Set<string>();
	for (const { meta } of childEntriesOf(node)) {
		index.add(meta.name);
		for (const alias of meta.aliases ?? []) {
			index.add(alias);
		}
	}
	return index;
}

/** A sibling with the same name or alias would make the earlier command unreachable. */
function checkSiblingNames(
	parent: CommandNode,
	head: AddedChild | undefined,
	definitions: ReadonlyArray<AnyCommandDefinition>,
): void {
	const siblingSpellings = takeSpellingIndex(parent);
	for (const definition of definitions) {
		const spellings = [
			definition.name,
			...(definition[commandDefinitionInternal].meta.aliases ?? []),
		];
		if (spellings.some((spelling) => siblingSpellings.has(spelling))) {
			throw new CrustError(
				"DEFINITION",
				`Command name "${definition.name}" is already registered on this command`,
				{
					subject: "command",
					name: definition.name,
					reason: "command-collision",
				},
			);
		}
		for (const spelling of spellings) {
			siblingSpellings.add(spelling);
		}
	}
	if (head !== undefined) {
		spellingIndexes.set(head, siblingSpellings);
	}
}

// Unknown previous positional state remains open after appends.
type AppendedArgs<A extends ArgsDef, NewA extends ArgsDef> = readonly [...A, ...AttachedArgs<NewA>];

/** Configure-only capability of {@link Crust} passed to command recipes. */
export type CommandDefinitionBuilder<
	Flags extends FlagsDef = NoKeys,
	A extends ArgsDef = ArgsDef,
	Ctx extends ContextMap = NoKeys,
	Tree extends object = NoKeys,
	CtxFlags extends FlagsDef = NoKeys,
	Result = void,
	Deps extends ContextMap = NoKeys,
	Providers extends Record<string, ContextValue> = NoKeys,
> = Crust<
	Flags,
	A,
	Ctx,
	Tree,
	CtxFlags,
	BuilderFacts<NoKeys, Deps, Providers>,
	Result,
	NoKeys,
	string,
	"recipe"
>;

type ShapeOfBuilder<B> = [B] extends [never]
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
type DepsOfBuilder<B> =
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

type DefinitionsTree<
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
			: [IsClosedName<N>, IsClosedName<Al[number]>] extends [true, true]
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
type AppShape<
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

// Literal keys only: an open record's index signature names no entry to replace.
type LiteralKeys<T> = keyof { [K in keyof T as string extends K ? never : K]: 0 };

// An Extension entry that overlaps an earlier one passes preparation as a same-id
// re-registration, where the later Extension replaces the earlier, so its entries win. It also
// passes when a later registration removes one of two different Extensions; the later entry still
// wins here, though the earlier one may be what runs.
type ReplaceEntries<Base, Next> = [LiteralKeys<Base> & LiteralKeys<Next>] extends [never]
	? Base & Next
	: { [K in keyof Base as K extends LiteralKeys<Next> ? never : K]: Base[K] } & Next;

/** `readonly [id, flag names]` for each literal Extension id registered so far; see `ReplacedFlagNames`. */
type ExtensionFlagNamesOf<S extends AnyBuilderFacts> = Exclude<S["extensionFlagNames"], undefined>;

/** An Extension's literal id; `never` for a runtime-only one, which the types cannot follow. */
type ExtensionLiteralId<E> = E extends { readonly id: infer Id extends string }
	? IsUnion<Id> extends true
		? never
		: IsClosedName<Id> extends true
			? Id
			: never
	: never;

// Only a registration that certainly happens retires an id: not a conditional or open list.
type DefiniteExtensionIds<Es extends ReadonlyArray<AnyExtension>> =
	IsStaticTuple<Es> extends true ? ExtensionLiteralId<Es[number]> : never;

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

// A same-id registration replaces the earlier one at runtime, so the flags only the earlier one
// contributed are gone; the later one's own come back through `ReplaceEntries`.
type ReplacedFlagNames<S extends AnyBuilderFacts, Es extends ReadonlyArray<AnyExtension>> = Extract<
	ExtensionFlagNamesOf<S>,
	readonly [DefiniteExtensionIds<Es>, unknown]
>[1];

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

function checkCommandName(name: string, aliases: ReadonlyArray<string> = []): void {
	if (name.trim() === "") {
		throw new CrustError("DEFINITION", "Command name must be a non-empty string", {
			subject: "command",
			name,
			reason: "empty-name",
		});
	}
	// Plain-object child registries cannot store this key without changing their prototype.
	if (name === "__proto__") {
		throw new CrustError("DEFINITION", 'Command name "__proto__" is reserved', {
			subject: "command",
			name,
			reason: "reserved-name",
		});
	}
	if (aliases.includes(name)) {
		throw new CrustError(
			"DEFINITION",
			`Command "${name}" must not list its own canonical name as an alias`,
			{
				subject: "command",
				name,
				reason: "alias-collision",
			},
		);
	}
}

function checkChildCommandName(name: string, aliases: ReadonlyArray<string> = []): void {
	checkCommandName(name, aliases);
	if (!isBareToken(name)) {
		throw new CrustError(
			"DEFINITION",
			`Command name "${name}" must not contain whitespace or start with "-"`,
			{ subject: "command", name, reason: "invalid-name" },
		);
	}
	for (const alias of aliases) {
		if (!isBareToken(alias)) {
			throw new CrustError("DEFINITION", `Command "${name}" has an invalid alias "${alias}"`, {
				subject: "command",
				name,
				reason: "invalid-alias",
			});
		}
	}
}

/**
 * Define a reusable, inert command under a required name.
 *
 * The recipe runs once per `.add()`, receiving a fresh builder.
 *
 * Static metadata belongs in `config`. Use `.as(name)` to add one definition under a different
 * name; the copy has no aliases, since they name the original.
 *
 * `name` and the aliases are checked here when the CLI runs from source and in
 * `crust build`.
 */
export function defineCommand<const Name extends string, Builder extends CommandRecipeResult>(
	name: Name,
	recipe: CommandRecipe<Builder>,
): CommandDefinition<Name, readonly [], ShapeOfBuilder<Builder>, DepsOfBuilder<Builder>>;
export function defineCommand<
	const Name extends string,
	const C extends CommandConfig,
	Builder extends CommandRecipeResult,
>(
	name: Name,
	config: C & LocalCommandConfigBrand<C>,
	recipe: CommandRecipe<Builder>,
): CommandDefinition<Name, AliasesOf<C>, ShapeOfBuilder<Builder>, DepsOfBuilder<Builder>>;

export function defineCommand(name: string, ...args: CommandArgs): CommandDefinition {
	return createCommandDefinition(name, args);
}

/** What `defineCommand()` and `.command()` take after the name: a recipe, or a config and a recipe. */
type CommandArgs =
	| readonly [recipe: CommandRecipe]
	| readonly [config: CommandConfig, recipe: CommandRecipe];

function startsWithRecipe(
	args: CommandArgs,
): args is CommandArgs & readonly [CommandRecipe, ...Array<unknown>] {
	return typeof args[0] === "function";
}

// Dispatched on whether the second argument is a function, which is what an untyped caller's
// call means: a recipe there runs and any third argument is ignored.
function createCommandDefinition(name: string, args: CommandArgs): CommandDefinition {
	const [config, recipe]: readonly [CommandConfig & { readonly version?: unknown }, CommandRecipe] =
		startsWithRecipe(args) ? [{}, args[0]] : args;
	if (process.env.CRUST_INTERNAL_BUILD !== "1") {
		checkChildCommandName(name, config.aliases);
	}

	const { sections, version: _rootVersion, ...metaRest } = config;
	const meta: Omit<CommandMeta, "name"> = { ...metaRest };
	if (config.aliases) {
		meta.aliases = [...config.aliases];
	}
	if (sections) {
		meta.sections = validateCommandSections(name, sections);
	}
	const internal: CommandDefinitionInternal = {
		name,
		recipe,
		meta,
	};
	const { aliases: _aliases, ...renamedMeta } = meta;
	// Aliases are a type-only phantom here; the overloads restate the configured ones.
	const named = <const DefName extends string>(
		defName: DefName,
		definitionMeta: Omit<CommandMeta, "name">,
	): CommandDefinition<DefName, readonly []> => {
		return Object.freeze({
			name: defName,
			as: <const NewName extends string>(newName: NewName) => {
				if (process.env.CRUST_INTERNAL_BUILD !== "1") {
					checkChildCommandName(newName);
				}
				return named(newName, renamedMeta);
			},
			[commandDefinitionInternal]: Object.freeze({
				...internal,
				name: defName,
				meta: definitionMeta,
			}),
		});
	};
	return named(name, meta);
}

/** Each Extension id's last registration, in its last position. */
function dedupeExtensions(
	registrations: ReadonlyArray<ExtensionRegistration>,
): Array<ExtensionRegistration> {
	return registrations.filter(
		(r, i) => registrations.findLastIndex((x) => x.extension.id === r.extension.id) === i,
	);
}

// ────────────────────────────────────────────────────────────────────────────
// Crust — Chainable builder class
// ────────────────────────────────────────────────────────────────────────────

/** Builder types beyond `Crust`'s own parameters: Context obligations, Extension contributions, output. */
type BuilderFacts<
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
type AnyBuilderFacts = {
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
type RecipeDepsOf<S extends AnyBuilderFacts> = Exclude<S["recipeDeps"], undefined>;

type ProvidersOf<S extends AnyBuilderFacts> = Exclude<S["providers"], undefined>;

/** Obligations of this node's stored action, never inherited by descendants. */
type ActionDepsOf<S extends AnyBuilderFacts> = Exclude<S["actionDeps"], undefined>;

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
			: R extends AsyncGenerator<infer Event, infer Returned>
				? readonly [result: Awaited<Returned>, events: ReadonlyArray<Event>]
				: readonly [result: Awaited<R>, events: undefined];

type OutputStateOf<S extends AnyBuilderFacts> = Exclude<S["output"], undefined>;

type OutputSchemaOf<S extends AnyBuilderFacts> = Exclude<OutputStateOf<S>["schema"], undefined>;

type ActionReturnOf<S extends AnyBuilderFacts> = OutputStateOf<S>["actionReturn"];

/**
 * What the action may return: anything, or the `.output()` schema's input (possibly awaited,
 * or the `return` value of an `async function*`).
 */
type ActionReturn<S extends AnyBuilderFacts> = [OutputSchemaOf<S>] extends [never]
	? unknown
	: | InferInput<OutputSchemaOf<S>>
		| PromiseLike<InferInput<OutputSchemaOf<S>>>
		| AsyncGenerator<unknown, InferInput<OutputSchemaOf<S>>>;

/**
 * The values an async generator action yields; `undefined` for any other (or no) action. Erased
 * builder states (`AnyCrust`, whose `output` is optional, and states whose action return
 * is `any`) may hold any action, so stay open.
 */
type ActionEvents<S extends AnyBuilderFacts> = undefined extends S["output"]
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
type DeclarationBrand<Return extends AnyActionCompletion | undefined, S extends OutputDeclaration> =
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
type DeclaredResultBrand<S extends AnyBuilderFacts, R> = [OutputSchemaOf<S>] extends [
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
type ActionReturnBrand<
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

type AfterFlags<State extends BuilderState, F extends FlagsDef> = Crust<
	State["flags"] & F,
	State["args"],
	State["ctx"],
	State["tree"],
	State["ctxFlags"],
	State["facts"],
	State["result"],
	State["meta"],
	string,
	State["caps"]
>;

type AfterArgs<State extends BuilderState, NewA extends ArgsDef> = Crust<
	State["flags"],
	AppendedArgs<State["args"], NewA>,
	State["ctx"],
	State["tree"],
	State["ctxFlags"],
	State["facts"],
	State["result"],
	State["meta"],
	string,
	State["caps"]
>;

type AfterUse<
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
	string,
	"recipe"
>;

type AfterProvide<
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
	string,
	Caps
>;

type AfterAction<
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
	Omit<Facts, "actionDeps" | "output"> & {
		readonly actionDeps: Ctx;
		readonly output: {
			readonly schema: OutputStateOf<Facts>["schema"];
			readonly actionReturn: ActionCompletion<R>;
		};
	},
	ActionResult<Facts, R>,
	Meta,
	string,
	Caps
>;

type AfterOutput<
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
	Omit<Facts, "output"> & {
		readonly output: { readonly schema: S; readonly actionReturn: ActionReturnOf<Facts> };
	},
	OutputResult<ActionReturnOf<Facts>, S>,
	Meta,
	string,
	Caps
>;

type AfterExtend<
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
> = Crust<
	// Not `MergeFlags`: re-instantiating an alias revisits its type arguments, so a chain of
	// `.extend()` calls would nest one `MergeFlags<…>` level per call (TS2589 at about 100 calls).
	// `ReplaceEntries` is a conditional, resolved at each call.
	ReplaceEntries<WithoutNames<Flags, ReplacedFlagNames<Facts, Es>>, ExtensionFlags<Es>>,
	A,
	MergeProviders<Ctx, ExtensionsProvidesOutput<Es>>,
	ExtensionCommandTree<Tree, Es, ExtensionCommandsOf<Facts>>,
	ReplaceEntries<WithoutNames<CtxFlags, ReplacedFlagNames<Facts, Es>>, ExtensionsProvidedFlags<Es>>,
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
	string,
	Caps
>;

type AfterAdd<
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
	// Only a recipe forwards its definitions' demands; an app's facts pass through unchanged.
	State["caps"] extends "recipe"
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
		: State["facts"],
	State["result"],
	State["meta"],
	string,
	State["caps"]
>;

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

type DefinitionDescendantValuesBrand<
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
type RecipeDepsKeys<B> = B extends { readonly _recipeTypes: { readonly deps: infer Deps } }
	? KeysOfAnyBranch<Deps>
	: never;

// Definitions that declare no dependency have nothing to brand: skip the per-definition tuple.
type ValidateAddedDeps<
	Ctx extends ContextMap,
	Ds extends ReadonlyArray<AnyCommandDefinition>,
	Known extends string,
> =
	// One `any` definition makes the whole union `any`, which shows no keys: check each slot then.
	IsAny<Ds[number]> extends true
		? ValidateDeclaredDeps<Ctx, Ds, Known>
		: [AddedDepsKeys<Ds[number]>] extends [never]
			? unknown
			: ValidateDeclaredDeps<Ctx, Ds, Known>;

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
	string,
	"recipe"
>;

type InlineCommandRecipe<State extends BuilderState, N extends string, B> = ((
	command: InlineCommandBuilder<State>,
) => B & ValidateInlineCommandDeps<State, N, NoInfer<B>>) &
	NoInfer<DescendantValuesBrand<{ child: ShapeOfBuilder<B> }, State["facts"]["demands"]>>;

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
type BuilderState = {
	// oxlint-disable-next-line typescript/no-explicit-any -- a typed constraint is related against every inferred receiver, quadratic over a chain, and `unknown` members cannot be indexed (`State["facts"]["demands"]`).
	readonly [K in keyof Crust["_state"]]: any;
};
// `State` is inferred both covariantly (`_state`) and contravariantly (`_stateIn`), so a union
// receiver whose branches differ in state finds no common `State` and the call is rejected.
type StateReceiver<State> = {
	readonly _state: State;
	readonly _stateIn: (state: State) => void;
};
// Explicit type arguments skip `this` inference and bind `State` to this default. Rejecting
// the receiver beats typing the call against a broad state that drops every accumulated type.
// An explicit `State` such as `any` is not guarded: like a widened explicit `Ds`, it opts out.
type ExplicitTypeArgumentsError = {
	readonly FIX_EXPLICIT_TYPE_ARGUMENTS: "Builder methods infer their type arguments; remove the explicit type arguments";
} & { readonly [K in keyof Crust["_state"]]: never };

/** The builder of a state, such as the one a `.group()` block's last call left. */
type BuilderFromState<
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
	string,
	Caps
>;

/** What a `.group()` block receives: its first call makes it a command group or a flag group. */
export interface GroupBuilder<State> extends CommandGroupBuilder<State> {
	/** Define local flags listed under this group's heading; see `Crust.flags`. */
	flags<const F extends FlagsInput, S extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<S>,
		flags: F & FlagRecordErrors<F>,
	): FlagGroupBuilder<AfterFlags<S, DefinedFlags<F>>["_state"]>;
}

// A builder has `_state`, `add`, `command`, and `flags` too; the brand keeps a block from returning one.
declare const groupHandleBrand: unique symbol;

/** A `.group()` block that registers commands; it takes no flags. */
export interface CommandGroupBuilder<State> {
	/** @internal */
	readonly [groupHandleBrand]: true;
	/** @internal */
	readonly _state: State;
	/** @internal */
	readonly _stateIn: (state: State) => void;
	/** Register command definitions listed under this group's heading; see `Crust.add`. */
	add<
		const Ds extends ReadonlyArray<AnyCommandDefinition> = never,
		S extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<S>,
		...definitions: Ds &
			ValidateAddedDeps<S["ctx"], Ds, KnownDepsAt<S>> &
			DefinitionDescendantValuesBrand<Ds, S["facts"]["demands"]>
	): CommandGroupBuilder<AfterAdd<S, Ds>["_state"]>;
	/** Define a subcommand inline, listed under this group's heading; see `Crust.command`. */
	command<
		const N extends string,
		B extends CommandRecipeResult,
		S extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<S>,
		name: N,
		recipe: InlineCommandRecipe<S, N, B>,
	): CommandGroupBuilder<
		AfterAdd<
			S,
			readonly [CommandDefinition<N, readonly [], ShapeOfBuilder<B>, DepsOfBuilder<B>>],
			S["ctxFlags"]
		>["_state"]
	>;
	command<
		const N extends string,
		const C extends CommandConfig,
		B extends CommandRecipeResult,
		S extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<S>,
		name: N,
		config: C & LocalCommandConfigBrand<C>,
		recipe: InlineCommandRecipe<S, N, B>,
	): CommandGroupBuilder<
		AfterAdd<
			S,
			readonly [CommandDefinition<N, AliasesOf<C>, ShapeOfBuilder<B>, DepsOfBuilder<B>>],
			S["ctxFlags"]
		>["_state"]
	>;
}

/** A `.group()` block that defines flags; it takes no commands. */
export interface FlagGroupBuilder<State> {
	/** @internal */
	readonly [groupHandleBrand]: true;
	/** @internal */
	readonly _state: State;
	/** @internal */
	readonly _stateIn: (state: State) => void;
	/** Define more local flags listed under this group's heading; see `Crust.flags`. */
	flags<const F extends FlagsInput, S extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<S>,
		flags: F & FlagRecordErrors<F>,
	): FlagGroupBuilder<AfterFlags<S, DefinedFlags<F>>["_state"]>;
}

/**
 * The handles one `.group()` call created, each with its builder and what its block registered so
 * far; handles stay immutable, like builders. One table per call, so a handle from another block
 * is no key in it.
 */
type GroupHandles = WeakMap<object, { readonly builder: AnyBuilder; readonly group: CommandGroup }>;

/** The runtime handle a `.group()` block receives; `GroupBuilder` adds the types. */
interface ErasedGroupHandle {
	add(...definitions: ReadonlyArray<AnyCommandDefinition>): ErasedGroupHandle;
	command(name: string, ...rest: ReadonlyArray<unknown>): ErasedGroupHandle;
	flags(record: FlagsInput): ErasedGroupHandle;
}

/** `Crust.command` as an erased handle calls it: the typed overloads cannot take a forwarded recipe. */
interface ErasedCommandMethod {
	command(name: string, ...rest: ReadonlyArray<unknown>): AnyBuilder;
}

function groupHandle(
	handles: GroupHandles,
	builder: AnyBuilder,
	group: CommandGroup,
): ErasedGroupHandle {
	const { title } = group;
	const forward: ErasedCommandMethod = builder;
	const commands = (next: AnyBuilder, names: ReadonlyArray<string>) =>
		groupHandle(
			handles,
			next,
			Object.freeze({
				title,
				commands: Object.freeze([...("commands" in group ? group.commands : []), ...names]),
			}),
		);
	const handle: ErasedGroupHandle = {
		add: (...definitions: ReadonlyArray<AnyCommandDefinition>) =>
			commands(
				builder.add(...definitions),
				definitions.map(({ name }) => name),
			),
		command: (name: string, ...rest: ReadonlyArray<unknown>) =>
			commands(forward.command(name, ...rest), [name]),
		flags: (record: FlagsInput) =>
			groupHandle(
				handles,
				builder.flags(record),
				Object.freeze({
					title,
					flags: Object.freeze([...("flags" in group ? group.flags : []), ...Object.keys(record)]),
				}),
			),
	};
	handles.set(handle, { builder, group });
	return handle;
}

/** Completed applications expose inspection and invocation, not authoring after erasure. */
export type AnyCrust = Pick<
	Crust<
		FlagsDef,
		ArgsDef,
		Record<string, ContextValue>,
		CommandTree,
		FlagsDef,
		AnyBuilderFacts,
		unknown,
		RootCommandMeta
	>,
	"_types" | "run" | "execute" | "snapshot"
>;

type DefinedRootMetaKeys<Meta extends RootCommandMeta | undefined> = {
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

/**
 * Chainable builder for defining CLI commands with full type inference.
 *
 * Generic parameters:
 * - `Flags` — flags defined locally or installed by provided or used Contexts
 * - `A` — positional argument definitions
 * - `Ctx` — provided Context values
 * - `Tree` — command shapes accumulated by `.add()` for typed `run()`
 * - `CtxFlags` — Context-owned flags accumulated by `.provide()` and `.use()`, inherited
 *   by the shapes of inline `.command()` children added afterwards (recursive Extension
 *   flags reach every command and are applied where shapes are read; see `TreeWithRecursiveFlags`)
 * - `Result` — this command's result type: the awaited `.output()` schema output, or
 *   else the awaited return type of its action
 * - `Meta` — authored root metadata available to Extension requirements
 * - `Caps` — root application or configure-only recipe capabilities
 *
 * @example
 * ```ts
 * const app = new Crust("my-cli")
 *   .flags({ verbose: { type: "boolean", short: "v" } })
 *   .args({ name: "file", type: "string", required: true })
 *   .action(({ args, flags, stdout }) => {
 *     stdout(`${args.file} ${flags.verbose}`);
 *   });
 * ```
 */
export class Crust<
	Flags extends FlagsDef = NoKeys,
	A extends ArgsDef = [],
	// Context proof is invariant: a completed holder must not masquerade as an empty root.
	Ctx extends ContextMap = NoKeys,
	Tree extends object = NoKeys,
	CtxFlags extends FlagsDef = NoKeys,
	Facts extends AnyBuilderFacts = BuilderFacts,
	Result = void,
	const out Meta extends RootCommandMeta | undefined = NoKeys,
	// Constructors cannot declare generics; append Name to preserve explicit type-argument order.
	const Name extends string = string,
	Caps extends "app" | "recipe" = "app",
> {
	/** @internal — not `private`: declaration emit erases private member types, dropping the proof from dist. */
	declare readonly _contextProof: (
		state: [Flags, A, Ctx, CtxFlags, Facts["demands"], ActionDepsOf<Facts>, Caps],
	) => void;

	/** @internal — recipe state, without structural inference through builder methods. */
	declare readonly _recipeTypes: {
		readonly shape: CommandShape<A, Flags, Tree, Result, ProvidersOf<Facts>, ActionEvents<Facts>>;
		readonly deps: RecipeDepsOf<Facts>;
		readonly proof?: (
			state: [
				CommandInputShape<
					CommandShape<A, Flags, Tree, Result, ProvidersOf<Facts>, ActionEvents<Facts>>
				>,
				RecipeDepsOf<Facts>,
			],
		) => void;
	};

	/** @internal — builder state read through `this` so method signatures never name class parameters. */
	declare readonly _state: {
		readonly flags: Flags;
		readonly args: A;
		readonly ctx: Ctx;
		readonly tree: Tree;
		readonly ctxFlags: CtxFlags;
		readonly facts: Facts;
		readonly result: Result;
		readonly meta: Meta;
		readonly caps: Caps;
	};
	// A method signature is bivariant, so this adds no variance to the class itself.
	/** @internal */
	declare readonly _stateIn: {
		bivariant(
			state: Crust<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Meta, Name, Caps>["_state"],
		): void;
	}["bivariant"];

	/** Supported type-level seam exposing the application's inferred command types. */
	declare readonly _types: {
		flags: Flags;
		args: A;
		ctx: Ctx;
		tree: AppShape<A, Flags, Tree, Result, Facts>["children"];
		shape: AppShape<A, Flags, Tree, Result, Facts>;
		readonly rootMeta: Meta;
		readonly caps: Caps;
	};

	private node: CommandNode;

	/** One object per constructed builder, shared by its clones: `materialize` checks a recipe returned its own builder. */
	private lineage: object;

	/**
	 * Create a new root command builder.
	 *
	 * @param name - The command name.
	 * @param metadata - Optional root description, version, usage, examples, documentation sections, and keys packages add through `CommandExtras`.
	 */
	constructor(
		nameInput: Name &
			(NoKeys extends Meta ? unknown : { readonly FIX_ROOT_META: "This root requires metadata" }),
	);
	constructor(
		nameInput: Name,
		meta: Meta &
			(
				| undefined
				| (RootCommandMeta & {
						[K in Exclude<keyof Meta, RootMetaKey>]: never;
				  })
			),
	);

	constructor(nameInput: Name, ...metadata: [meta?: RootCommandMeta | undefined]) {
		const meta: RootCommandMeta = metadata[0] ?? {};
		const name: string = nameInput;
		if (process.env.CRUST_INTERNAL_BUILD !== "1") {
			checkCommandName(name);
		}
		this.node = createCommandNode(name);
		if (meta.description !== undefined) {
			this.node.meta.description = meta.description;
		}
		if (meta.version !== undefined) {
			this.node.meta.version = meta.version;
		}
		if (meta.usage !== undefined) {
			this.node.meta.usage = meta.usage;
		}
		if (meta.examples !== undefined) {
			this.node.meta.examples = [...meta.examples];
		}
		if (meta.sections !== undefined) {
			this.node.meta.sections = validateCommandSections(name, meta.sections);
		}
		// Keys packages add through `CommandExtras` pass through, as `defineCommand()` passes them.
		this.node.meta = {
			...this.node.meta,
			...Object.fromEntries(extraEntries(meta, CORE_COMMAND_KEYS)),
		};
		this.lineage = {};
	}

	/** A builder of the same class and lineage whose node applies `nodeOverrides`. */
	private clone(nodeOverrides: Partial<CommandNode>): this {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The library returns `any` for prototype cloning; the clone preserves the receiver's prototype without invoking its constructor and initializes Crust's `node` and `lineage`.
		const cloned = Object.create(Object.getPrototypeOf(this) as object) as this;
		// A builder node is never mutated once its creating method returns, so the
		// containers a method leaves unchanged are shared, not copied. A method that
		// mutates the clone afterwards (registerFlag) must override those containers
		// with fresh copies here so failures stay private to the clone.
		cloned.node = { ...this.node, ...nodeOverrides };
		cloned.lineage = this.lineage;
		return cloned;
	}

	/**
	 * Define local flags for this command from one record keyed by flag name
	 * (`{ "dry-run": { type: "boolean" } }`); values are written inline or created
	 * with `defineFlag(def)`.
	 *
	 * Repeated `.flags()` calls accumulate local flags. Returns a new builder
	 * with the combined local flag types. The original builder is not mutated.
	 *
	 * @param flags - Flag definitions keyed by canonical name
	 * @returns A new `Crust` instance with the given flags
	 */
	// Combined union signatures can lose rest-tuple inference. Registration inputs
	// (use/provide/add) default to never to reject that fallback without mapping the
	// receiver. flags/args/add/command reject differing builder states through
	// `StateReceiver`; extend keeps a this-bound phantom.
	flags<const F extends FlagsInput, State extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<State>,
		flags: F & FlagRecordErrors<F>,
	): AfterFlags<State, DefinedFlags<F>>;

	flags(record: FlagsInput): AnyBuilder {
		const cloned = this.clone(cloneFlagRegistry(this.node));
		for (const [name, def] of flagRecordEntries(record)) {
			registerFlag(cloned.node, name, def, "local");
		}
		return cloned;
	}

	/**
	 * Define positional arguments for this command; argument order is the
	 * order they are passed (created with `defineArg(name, def)` or written
	 * inline).
	 *
	 * Repeated `.args()` calls append in call order. Returns a new builder with
	 * the combined args types. The original builder is not mutated.
	 *
	 * @param defs - Positional argument definitions, in positional order
	 * @returns A new `Crust` instance with the combined args
	 */
	args<const NewA extends ArgsDef, State extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<State>,
		...defs: NewA & AppendArgsErrors<State["args"], NewA>
	): AfterArgs<State, NewA>;

	args(...defs: ArgsDef): AnyBuilder {
		const combined = [...this.node.args, ...defs.map(normalizeArg)];
		return this.clone({ args: combined });
	}

	/**
	 * Declare Contexts this command consumes without supplying their values.
	 * Factory references are retained while setup stays lazy. An Extension, or
	 * Extension factory, stands for the Contexts that Extension provides. `ctx` gains these
	 * Contexts only: to read one their setup uses, name it too. The command,
	 * and its inline `.command()` children added afterwards, parse the flags these
	 * Contexts own, and those of the Contexts their setup uses, transitively. A same-name provider of
	 * another factory must own exactly the declared flags, or preparing the app throws `DEFINITION`.
	 */
	use<const Us extends readonly [UseSource, ...Array<UseSource>] = never>(
		...sources: Us &
			DeclaredDependencyValuesBrand<UsedContexts<Us>, ProvidersOf<Facts>> &
			(Caps extends "recipe"
				? unknown
				: {
						readonly FIX_USE_ON_APP: "An app supplies a Context with .provide(context()); .use() declares the Contexts a command reads";
					})
	): AfterUse<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Us, Meta>;

	use(...sources: ReadonlyArray<UseSource>): AnyBuilder {
		if (process.env.CRUST_INTERNAL_NO_CONTEXTS !== "1") {
			const demands: Array<AnyContextInstance | AnyContextFactory> = [];
			const extensions: Array<string> = [];
			for (const source of sources) {
				if ("contextName" in source) {
					demands.push(definingOf(source));
					continue;
				}
				// A factory's provided Contexts are known only per call: the extended Extension's, which
				// its providers tag on this node when the app materializes the command (none otherwise).
				if (typeof source === "function") {
					extensions.push(source.id);
					for (const { instance, extension } of this.node.contexts) {
						if (extension === source.id) {
							demands.push(instance);
						}
					}
					continue;
				}
				// An instance is matched by its defining id, as `.extend()` registers it, and its
				// provided instances are demanded as given, so `.of()` values need no dependencies.
				const { id, provide } = definingOf(source) as {
					readonly id: string;
					readonly provide: ReadonlyArray<AnyContextInstance>;
				};
				extensions.push(id);
				demands.push(...provide);
			}
			const cloned = this.clone({
				...cloneFlagRegistry(this.node),
				demands: [...this.node.demands, ...demands],
				usedExtensions: [...this.node.usedExtensions, ...extensions],
			});
			installContextFlags(cloned.node, demandedFactories(demands));
			return cloned;
		}
		return featureLeftOut("Contexts");
	}

	/**
	 * Attach Contexts — named command dependencies — to this command.
	 *
	 * Contexts are inherited by descendant commands and constructed lazily when
	 * their `ctx` property is accessed. Dependency order within one call does not
	 * affect construction. Disposable values are released in
	 * reverse construction order after post-run hooks.
	 *
	 * Context-owned flags are parsed by this command, by inline `.command()` children
	 * added afterwards, and by reusable commands that declare the Context with `.use()`.
	 * A Context-owned flag that collides with a flag of this command throws `DEFINITION`
	 * when the CLI runs from source and in `crust build`.
	 *
	 * Context `sections` document only this command, never descendants. Preparation throws
	 * `DEFINITION` when one repeats a section title already on this command.
	 */
	provide<const Cs extends ReadonlyArray<AnyContextInstance> = never>(
		...instances: Cs &
			KnownContextInstances<Cs> &
			ValidateContextNames<Caps extends "recipe" ? ProvidersOf<Facts> : Ctx, Cs> &
			ValidateContextDeps<Ctx, Cs> &
			DeclaredDependencyValuesBrand<
				Facts["demands"] & RecipeDepsOf<Facts> & ActionDepsOf<Facts>,
				ContextsOutput<NoInfer<Cs>>
			>
	): AfterProvide<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Cs, Meta, Caps>;

	provide(...inputs: ReadonlyArray<AnyContextInstance>): AnyBuilder {
		if (process.env.CRUST_INTERNAL_NO_CONTEXTS !== "1") {
			const instances = inputs.map(definingOf);
			validateContextAvailability(
				[
					// Applied only at preparation, but already available to this node.
					...this.node.extensions.flatMap(({ extension }) => extension.provide),
					...this.node.contexts.map(({ instance }) => instance),
					...instances,
				],
				instances,
			);

			// Positional by design: providers reach only this node and children added
			// afterwards (flag scoping; see definition.test.ts). Extension `.provide()`
			// differ deliberately: they are application-wide, applied to every command at preparation.
			const cloned = this.clone({
				...cloneFlagRegistry(this.node),
				contexts: [...this.node.contexts, ...instances.map((instance) => ({ instance }))],
				providedContexts: [...this.node.providedContexts, ...instances],
			});
			const declared = declaredContextNames([
				...this.node.inheritedDemands,
				...demandedFactories(this.node.demands),
			]);
			// Shared with this builder: copied once, on the first change.
			let flagContexts: Map<string, ReadonlyArray<string>> | undefined;
			for (const instance of instances) {
				const flags = Object.entries(instance.ownedFlags);
				// Fulfilling a `.use()` demand of this command or an inline ancestor shares the flags it
				// installed; preparation checks that the provider owns exactly those.
				if (flags.length === 0 || declared.has(instance.name)) {
					continue;
				}
				for (const [name, def] of flags) {
					registerFlag(cloned.node, name, def, "owned", `Context "${instance.name}"`);
				}
				flagContexts ??= new Map(this.node.flagContexts);
				flagContexts.set(instance.name, [
					...(flagContexts.get(instance.name) ?? []),
					...flags.map(([name]) => name),
				]);
			}
			if (flagContexts) {
				cloned.node.flagContexts = flagContexts;
			}

			return cloned;
		}
		return featureLeftOut("Contexts");
	}

	/**
	 * Declare the shape of this command's result with a Standard Schema
	 * (Zod, Valibot, ArkType, …).
	 *
	 * Declare it before `.action()`: TypeScript then checks the action's return
	 * against the schema's input type. After the action resolves, Core validates
	 * its result with the schema and returns the schema's output as the result,
	 * typed in `run()`; a command without an action validates `undefined`. Nothing is
	 * validated when an Extension flag handler or `noAction` takes over. A result
	 * the schema rejects fails the invocation with an `OUTPUT` {@link CrustError}.
	 * Tooling reads the result's JSON Schema from `CommandSnapshot.outputSchema`,
	 * and `CommandSnapshot.output` is `true` either way. Declaring it also tells
	 * `json()` that the result is the command's output: under `--json`, stdout
	 * carries only the JSON and the text the action prints with `stdout()` is dropped
	 * in favor of it ({@link https://crustjs.com/docs/modules/extensions/json}).
	 *
	 * After `.action()`, TypeScript checks the action's awaited return against the new
	 * schema's input instead. Calling `.output()` again replaces the schema. The
	 * original builder is not mutated.
	 *
	 * A Standard Typed declaration, an object with `~standard` but no `validate`, such as a
	 * `StandardJSONSchema<T>` with only its `jsonSchema` converters, declares the result's
	 * type (and JSON Schema) without validating it: TypeScript's check of the action's
	 * completed result is the only check, and the result is returned as the action gave it. It
	 * transforms nothing, so its input and output types must be the same; and until an
	 * action is registered the result is `unknown` (`undefined` without an action).
	 *
	 * @param schema - Standard Schema, or Standard Typed declaration, for the action result
	 * @returns A new `Crust` instance with the output schema registered
	 */
	output<S extends StandardSchema>(
		schema: S & ActionReturnBrand<ActionReturnOf<Facts>, S>,
	): AfterOutput<Flags, A, Ctx, Tree, CtxFlags, Facts, S, Meta, Caps>;

	// A separate signature, so a generic `S extends StandardSchema` resolves without the
	// declaration rules. A union of a validating schema and a declaration matches neither.
	output<S extends OutputDeclaration>(
		schema: S & DeclarationBrand<ActionReturnOf<Facts>, S>,
	): AfterOutput<Flags, A, Ctx, Tree, CtxFlags, Facts, S, Meta, Caps>;

	output(schema: OutputSchema): AnyBuilder {
		return this.clone({ outputSchema: schema });
	}

	/**
	 * Define the Command Action — the function that implements this
	 * command's behavior after its inputs are ready.
	 *
	 * The action receives a {@link CrustCommandContext} with `args` typed from
	 * `.args()` and `flags` typed from the accumulated `Flags`.
	 *
	 * After `.output(schema)`, the action must return the schema's input type
	 * (or a promise of it), and the command result is typed as the schema's output.
	 *
	 * An `async function*` action streams events: each yielded value goes live to the selected
	 * Renderer's `event` and the caller's `onEvent` option and is collected in the outcome's
	 * `events`, and its `return` value is the result. Events are never printed by default.
	 *
	 * Calling `.action()` again replaces the command behavior and its Context obligations
	 * on the new builder. Later local providers must satisfy the bound Context value types;
	 * descendants may shadow independently. The original builder is not mutated.
	 *
	 * @param action - The Command Action function
	 * @returns A new `Crust` instance with the action registered
	 */
	// Keeps class parameters: it runs once per builder, and on a builder union `ctx` must stay
	// the union of every branch's Contexts, which a single inferred `State` cannot express.
	action<R extends ActionReturn<Facts>>(
		this: DeclaredResultBrand<Facts, R>,
		action: (ctx: NoInfer<CrustCommandContext<A, Flags, Ctx>>) => R,
	): AfterAction<Flags, A, Ctx, Tree, CtxFlags, Facts, R, Meta, Caps>;

	action(action: (ctx: CrustCommandContext<A, Flags, Ctx>) => ActionReturn<Facts>): AnyBuilder {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the node stores every action under the erased context; dispatch builds each action's `ctx` from the same definitions that type it here.
		return this.clone({ run: action as CommandAction });
	}

	/**
	 * Register one or more CLI Extensions on the application root.
	 *
	 * Extensions are application-wide: they own the flags and commands they
	 * contribute. Repeated calls accumulate Extensions in registration order,
	 * except that registering an Extension id again keeps only the last
	 * registration — its contributions and providers replace the earlier ones
	 * and its hooks run once, at the later position. A literal flag or command name
	 * the later registration contributes again takes its type. For a literal id
	 * certainly registered again in a later call (not through a conditional
	 * Extension or list, or an array of unknown length), the flags only the earlier registration
	 * contributed leave the types too, except in inline `.command()` children declared
	 * between the two calls, for flags of Contexts the earlier one's hooks `.use()`, and
	 * when an explicit `MetaKeys` argument (`defineExtension<"version">(id)`) widened the
	 * id to `string`; removed command paths can remain statically
	 * visible and reject with `COMMAND_NOT_FOUND`. When a registration that is not
	 * certain does replace the id, an action reads `undefined` for the earlier flags
	 * the types kept, and typed input that names them fails with `Unknown flag`.
	 * A command both registrations
	 * contribute in one call is typed as either one's result. An `.action()` bound
	 * before the later registration keeps the earlier flag types, so register
	 * Extensions before `.action()`. When two Extensions with different ids
	 * contribute the same flag and a later registration removes one of them, the
	 * flag keeps the later Extension's type in one call, whichever is left, and
	 * leaves the types when a later call retires an id's flags. An Extension with
	 * runtime-only command names makes `run()` results `unknown` for Extension
	 * commands registered up to and in that call, since it may replace their
	 * registration; app commands keep their types.
	 * Required root metadata keys are checked against the constructor's inferred
	 * metadata by TypeScript, not at runtime.
	 * Recipe builders cannot call this root-only method.
	 *
	 * This only records the list. The app applies the final list when it prepares
	 * (first run, `snapshot()`, `at()`, or `crust build`), so commands added before
	 * and after `.extend()` get Extensions alike. An Extension-provided Context
	 * replaces a same-name root `.provide()` made before this call, not one made
	 * after it, and never a command's own. Flags owned by Extension-provided
	 * Contexts come before each command's own. Flag collisions and missing Contexts
	 * are `DEFINITION` errors at preparation, so a later same-id registration can
	 * replace a conflicting earlier one.
	 */
	// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- `_Union` is a phantom bound to `this`: builders in a union then have different type-parameter lists, so TypeScript refuses to merge their `extend` signatures, a merge that loses the rest tuple's inference.
	extend<const Es extends ReadonlyArray<AnyExtension>, _Union extends this = never>(
		this: { readonly _types: { readonly caps: "app" } },
		...extensions: Es & {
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
		}
	): AfterExtend<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Es, Meta, Caps>;

	extend(...inputs: ReadonlyArray<AnyExtension<DefinedRootMetaKeys<Meta>>>): AnyBuilder {
		// Root `.provide()` only appends, so the Context count marks this call's position.
		const position = this.node.contexts.length;
		const registrations = inputs.map((input) => ({
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `AnyExtensionData` omits dependency-specific hooks and handlers; `createExtension` seals a full `ExtensionData`, and `.extend()` has checked the handle's attachment requirements before storing it.
			extension: definingOf(input) as ExtensionData,
			position,
		}));
		// Only recorded: preparation applies the final list (see buildExtensionTree), so a
		// later same-id registration can still replace a conflicting earlier one.
		return this.clone({
			extensions: dedupeExtensions([...this.node.extensions, ...registrations]),
		});
	}

	/**
	 * Register inert reusable command definitions, each
	 * under its own carried name (use `.as(name)` to rename).
	 *
	 * Sibling names and aliases are checked immediately. Recipes materialize
	 * on first use, when inherited-flag collisions and Context demands are
	 * also checked. Use `await app.snapshot()` to validate the full tree
	 * without running Command Actions. Like every definition check, these run
	 * from source and in `crust build`, not in built artifacts.
	 */
	add<
		const Ds extends ReadonlyArray<AnyCommandDefinition> = never,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<State>,
		...definitions: Ds &
			ValidateAddedDeps<State["ctx"], Ds, KnownDepsAt<State>> &
			DefinitionDescendantValuesBrand<Ds, State["facts"]["demands"]>
	): AfterAdd<State, Ds>;

	add(...definitions: ReadonlyArray<AnyCommandDefinition>): AnyBuilder {
		return this.addDefinitions(definitions);
	}

	/**
	 * Define a subcommand inline, on the root or inside another command's recipe.
	 *
	 * The recipe builder is seeded with the Contexts and Context-owned flags
	 * accumulated on this builder so far — the call site. In a recipe, those are
	 * its `.use()` and `.provide()` Contexts. Contexts provided after `.command()`
	 * are not visible to it, matching the positional runtime semantics of
	 * `.provide()`. Unlike `.add(defineCommand(name, recipe))`, the command parses
	 * those Contexts' flags without `.use()`, because its `ctx` exposes them, and its
	 * action's `flags` type includes them.
	 *
	 * Static metadata (description, aliases, hidden, usage, examples, sections) belongs in
	 * `config`, as with `defineCommand(name, config, recipe)`.
	 * Extract to `defineCommand` when a command needs its own file or reuse.
	 */
	command<
		const N extends string,
		B extends CommandRecipeResult,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<State>,
		name: N,
		recipe: InlineCommandRecipe<State, N, B>,
	): AfterAdd<
		State,
		readonly [CommandDefinition<N, readonly [], ShapeOfBuilder<B>, DepsOfBuilder<B>>],
		State["ctxFlags"]
	>;
	command<
		const N extends string,
		const C extends CommandConfig,
		B extends CommandRecipeResult,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<State>,
		name: N,
		config: C & LocalCommandConfigBrand<C>,
		recipe: InlineCommandRecipe<State, N, B>,
	): AfterAdd<
		State,
		readonly [CommandDefinition<N, AliasesOf<C>, ShapeOfBuilder<B>, DepsOfBuilder<B>>],
		State["ctxFlags"]
	>;

	command(name: string, ...args: CommandArgs): AnyBuilder {
		// Materialization seeds the child node from this node's contexts and owned flags, which
		// the inline overloads' recipe types restate.
		const definition = createCommandDefinition(name, args);
		const internal = Object.freeze({
			...definition[commandDefinitionInternal],
			inline: true as const,
		});
		return this.addDefinitions([{ ...definition, [commandDefinitionInternal]: internal }]);
	}

	/**
	 * List the commands or the flags a block registers under one heading in help and the other
	 * documentation surfaces. The block's first call decides: `g.add()` and `g.command()` make a
	 * command group, `g.flags()` a flag group, and the other kind is then a compile error. Blocks
	 * do not nest. A group changes documentation only, never routing, parsing, or types; the
	 * parent decides it, so one definition can sit in different groups under different parents.
	 *
	 * @example
	 * ```ts
	 * new Crust("app")
	 *   .group("Core commands", (g) => g.add(deploy).command("logs", (c) => c.action(() => {})))
	 *   .group("Resources", (g) => g.flags({ memory: { type: "string", valueName: "bytes" } }));
	 * ```
	 */
	group<
		R extends CommandGroupBuilder<BuilderState> | FlagGroupBuilder<BuilderState>,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<State>,
		title: string,
		block: (group: GroupBuilder<State>) => R,
	): BuilderFromState<R["_state"]>;

	// The block is called with an ErasedGroupHandle.
	// oxlint-disable-next-line typescript/no-explicit-any -- the overload's block takes a `GroupBuilder<State>`, which no erased handle type relates to, and an implementation signature must accept every overload's parameters.
	group(title: string, block: (group: any) => object): AnyBuilder {
		const handles: GroupHandles = new WeakMap();
		const entry = handles.get(block(groupHandle(handles, this, { title, commands: [] })));
		// The types admit a handle of another block, or a look-alike such as a Proxy of a handle.
		if (!entry) {
			throw new CrustError(
				"DEFINITION",
				`Group "${title}" block must return the group builder it received or one its calls returned`,
				{ subject: "command", name: this.node.meta.name, reason: "foreign-group-handle" },
			);
		}
		const { builder, group } = entry;
		const names = "commands" in group ? group.commands : group.flags;
		if (names.length === 0) {
			return builder;
		}
		return builder.clone({ groups: Object.freeze([...(builder.node.groups ?? []), group]) });
	}

	private addDefinitions(definitions: ReadonlyArray<AnyCommandDefinition>): this {
		// Recipes run later, on first use (see ChildEntry), each against this builder as its
		// parent, never an earlier sibling; builders are immutable, so capturing the node is safe.
		const parent = this.node;
		let head = parent.addedChildren;
		for (const definition of definitions) {
			let childNode: CommandNode | undefined;
			head = {
				name: definition.name,
				meta: { name: definition.name, ...definition[commandDefinitionInternal].meta },
				resolve: () => (childNode ??= Crust.materialize(definition, parent)),
				next: head,
				definition,
				parent,
			};
		}
		if (process.env.CRUST_INTERNAL_BUILD !== "1") {
			checkSiblingNames(parent, head, definitions);
		}
		return this.clone({ addedChildren: head });
	}

	/**
	 * Prepare a frozen Command Snapshot for tooling such as man-page, skill,
	 * and build generators.
	 *
	 * Materializes Extension contributions and command definitions without
	 * calling Command Actions.
	 */
	snapshot(this: { readonly _types: { readonly caps: "app" } }): Promise<CommandSnapshot>;

	async snapshot(): Promise<CommandSnapshot> {
		return snapshotCommand(prepareInvocation(this.node, Crust.materialize).rootNode);
	}

	/**
	 * Programmatically invoke a typed command, quietly capturing its output.
	 * Returns completed, handled, or failed after cleanup without presenting errors.
	 * Use {@link execute} as the streaming terminal adapter.
	 *
	 * @param path - Typed path to the command to invoke (`[]` selects the root)
	 * @param input - Structured argument and flag values
	 * @param options - Optional `stdout(text)` / `stderr(text)` callbacks (also
	 *                  exposed to Command Actions and Extensions), an `onEvent(event)`
	 *                  callback for an async generator action's events, and an
	 *                  `AbortSignal` that cancels the invocation
	 */
	// `Path` is only constrained to strings, and the parameter is not intersected with `Path`:
	// either would erase the partial literal editors use for completions (see `KnownCommandPath`).
	run<const Path extends ReadonlyArray<string>>(
		this: RunWithoutInputThis<
			CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path>,
			{ readonly _types: { readonly caps: "app" } }
		>,
		path: KnownCommandPath<Path, Tree>,
	): Promise<ShapeRunOutcome<CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path>>>;
	run<
		const Path extends ReadonlyArray<string>,
		// Resolving the shape once here keeps contextual typing of a literal `input` from
		// re-walking the whole tree on every pass.
		S extends CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path> = CommandShapeAt<
			AppShape<A, Flags, Tree, Result, Facts>,
			Path
		>,
		const Input extends RunInput<S> | OmittableRunInput<S> = RunInput<S>,
	>(
		// The reverse check also rejects explicit subtypes that narrow results or add flags.
		this: [CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path>] extends [S]
			? { readonly _types: { readonly caps: "app" } }
			: never,
		path: KnownCommandPath<Path, Tree>,
		input: CheckedRunInput<S, Input> | OmittableRunInput<S>,
		options?: InvocationOptions<ShapeEvent<S>>,
	): Promise<ShapeRunOutcome<S>>;
	run<const Path extends ReadonlyArray<string>, const Input>(
		this: { readonly _types: { readonly caps: "app" } },
		path: KnownCommandPath<Path, Tree>,
		input: Input,
		// Validate after inference: a recursive Input intersection exhausts contextual typing
		// even for a broad string supplied to a simple choice flag. Check the whole
		// input union so a valid branch cannot hide an invalid one.
		...validation: [Input] extends [
			CompatibleRunInput<
				CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, NoInfer<Path>>,
				Input
			>,
		]
			? readonly [
					options?: InvocationOptions<
						ShapeEvent<CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, NoInfer<Path>>>
					>,
				]
			: readonly [invalidInput: never]
	): Promise<ShapeRunOutcome<CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path>>>;
	async run(
		path: ReadonlyArray<string>,
		...args: ReadonlyArray<unknown>
	): Promise<ShapeRunOutcome<CommandShape>> {
		return await Crust.runAt(this.node, path, args);
	}

	/**
	 * Bind a typed command path into a reusable {@link CommandHandle}.
	 *
	 * Validates the path eagerly against the prepared command tree, so an
	 * unknown path throws `COMMAND_NOT_FOUND` here rather than on the first
	 * `handle.run()`. The handle is bound to this builder's tree; commands added
	 * afterwards belong to the new builder returned by `.add()`.
	 *
	 * @param path - Typed path to the command to bind (`[]` selects the root)
	 * @throws {CrustError} COMMAND_NOT_FOUND when the path does not name a command
	 */
	at<const Path extends ReadonlyArray<string>>(
		this: { readonly _types: { readonly caps: "app" } },
		path: KnownCommandPath<Path, Tree>,
	): CommandHandle<CommandShapeAt<AppShape<A, Flags, Tree, Result, Facts>, Path>>;

	at(path: ReadonlyArray<string>): CommandHandle<CommandShape> {
		resolveTypedPath(prepareInvocation(this.node, Crust.materialize).rootNode, path);
		const node = this.node;
		const boundPath = Object.freeze([...path]);
		return {
			path: boundPath,
			async run(...args: ReadonlyArray<unknown>): Promise<ShapeRunOutcome<CommandShape>> {
				return await Crust.runAt(node, boundPath, args);
			},
		};
	}

	/**
	 * Parse `process.argv`, resolve subcommands, run Extension hooks, and
	 * execute the matched Command Action.
	 *
	 * This is the terminal CLI boundary — call it on the root builder. It
	 * renders a failure once (through Extension `onError` hooks, ending in the
	 * chosen Renderer's `error` or Core's default rendering), and resolves to the exit code, which
	 * it also assigns to `process.exitCode` once at the end: `0`, or the action's `exitCode(n)`;
	 * `1`, or a thrown value's non-zero integer `exitCode`; `2` for a `PARSE`, `VALIDATION`, or
	 * `COMMAND_NOT_FOUND` error; `130` for an `AbortError` cancellation, `143` when `SIGTERM`
	 * cancelled it, `141` when stdout's reader went away (see {@link ExecuteOptions}). After a
	 * `SIGINT` or `SIGTERM` cancelled the run, the exit code is `130` / `143` whatever the action
	 * did, and without injected `io` the process dies by that signal once its event loop drains
	 * (on `beforeExit`): code after `execute()` still runs, and calling `process.exit()` or
	 * changing `process.exitCode` keeps that exit instead.
	 *
	 * @param options - Optional overrides: custom `argv` and captured `io` for
	 *                   in-process testing of exit codes and rendered failures,
	 *                   an `onEvent(event)` callback for an async generator action's
	 *                   events, and a caller `signal` that cancels the invocation
	 * @returns The terminal exit code
	 */
	execute(
		this: { readonly _types: { readonly caps: "app" } },
		options?: ExecuteOptions,
	): Promise<number>;

	async execute(options?: ExecuteOptions): Promise<number> {
		// Terminal calls render failures and set process exit status instead of throwing.
		return await executeInvocation(this.node, options, Crust.materialize);
	}

	/** Build a definition's command node under `parent`, running its recipe on a fresh recipe builder. */
	private static materialize(
		this: void,
		definition: AnyCommandDefinition,
		parent: CommandNode,
		extensionId?: string,
	): CommandNode {
		const internal = definition[commandDefinitionInternal];
		const name = definition.name;

		const child = new Crust<
			NoKeys,
			[],
			NoKeys,
			NoKeys,
			NoKeys,
			BuilderFacts,
			void,
			NoKeys,
			string,
			"recipe"
		>(name);
		// A reusable definition parses only the flags of the Contexts it declares with `.use()`.
		if (internal.inline) {
			for (const [flagName, def] of Object.entries(parent.ownedFlags)) {
				registerFlag(child.node, flagName, def, "owned");
			}
			child.node.flagContexts = parent.flagContexts;
			child.node.inheritedDemands = [
				...parent.inheritedDemands,
				...demandedFactories(parent.demands),
			];
		}
		child.node.contexts = parent.contexts.map((context) => ({ ...context }));

		const configured = internal.recipe(child);
		if (process.env.CRUST_INTERNAL_BUILD !== "1" && configured.lineage !== child.lineage) {
			const owner = extensionId
				? `Extension "${extensionId}" command "${name}"`
				: `Command "${name}"`;
			throw new CrustError(
				"DEFINITION",
				`${owner} definition must return the same command builder it received`,
				{
					subject: extensionId ? "extension" : "command",
					name: extensionId ?? name,
					reason: "foreign-command-builder",
				},
			);
		}

		const childNode = cloneCommandNode(configured.node);

		validateContextAvailability(
			childNode.contexts.map(({ instance }) => instance),
			childNode.demands,
		);

		childNode.meta = { name, ...internal.meta };
		return childNode;
	}

	/** Shared runtime body of `Crust.run` and `CommandHandle.run`. */
	private static async runAt(
		node: CommandNode,
		path: ReadonlyArray<string>,
		args: ReadonlyArray<unknown>,
	): Promise<ShapeRunOutcome<CommandShape>> {
		if (process.env.CRUST_INTERNAL_NO_STRUCTURED_INPUT !== "1") {
			// SAFETY: the public overloads constrain structured input to this runtime value union.
			const input = (args[0] ?? {}) as RunInputPayload;
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `run` and bound `handle.run` forward erased argument lists; their public signatures constrain this slot to options for the selected command's event type.
			const options = args[1] as InvocationOptions | undefined;
			// Programmatic calls capture failures and never change process status.
			return await runInvocation(node, { path, input }, options, Crust.materialize);
		}
		return featureLeftOut("structured input");
	}
}
