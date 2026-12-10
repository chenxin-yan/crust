import type { StandardSchema } from "@crustjs/utils/schema";

import { contextRuntimeIn, definingOf } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	ContextBag,
	AnyContextInstance,
	ContextValue,
	ContextMap,
	ContextsOutput,
} from "../api/context.ts";
import type {
	AnyExtension,
	ExtensionData,
	ExtensionsProvidesOutput,
	RootMetaKey,
	UsedContexts,
	UseSource,
} from "../api/extension.ts";
import { CrustError } from "../errors.ts";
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
	MergeProviders,
	RunInputPayload,
	NoKeys,
} from "../types.ts";
import type { AppendArgsErrors } from "../validation/args.brands.ts";
import type { AliasesOf, LocalCommandConfigBrand } from "../validation/commands.brands.ts";
import type {
	KnownContextInstances,
	DeclaredDependencyValuesBrand,
	ValidateContextDeps,
	ValidateContextNames,
	ValidateDeclaredDeps,
	ValidateExtensionProvides,
} from "../validation/contexts.brands.ts";
import type { FlagRecordErrors, FlagsInput, DefinedFlags } from "../validation/flags.brands.ts";
import type {
	AnyBuilder,
	CommandRecipeResult,
	ShapeOfBuilder,
	DepsOfBuilder,
	ExtensionCheckAt,
	ExtensionCommands,
	AppShape,
	StateAppShape,
	BuilderFacts,
	AnyBuilderFacts,
	RecipeDepsOf,
	ProvidersOf,
	ActionDepsOf,
	ActionReturnOf,
	ActionReturn,
	ActionEvents,
	DeclarationBrand,
	DeclaredResultBrand,
	ActionReturnBrand,
	AppendedArgs,
	AfterUse,
	AfterProvide,
	AfterAction,
	AfterOutput,
	AfterExtend,
	DefinitionsTree,
	AddedFacts,
	ExtensionDemandValues,
	DescendantValuesBrand,
	DefinitionDescendantValuesBrand,
	ValidateAddedDeps,
	InlineCommandRecipe,
	BuilderState,
	StateReceiver,
	StateSink,
	ExplicitTypeArgumentsError,
	BuilderFromState,
	DefinedRootMetaKeys,
	MissingRootMetaBrand,
} from "./crust-types.ts";
import { resolveTypedPath } from "./dispatch.ts";
import { executeInvocation, SNAPSHOT_PATH_ENV } from "./execute-invocation.ts";
import { groupHandle } from "./group.ts";
import type { GroupBuilder, CommandGroupBuilder, FlagGroupBuilder, GroupHandles } from "./group.ts";
import { prepareInvocation, runInvocation } from "./invocation.ts";
import {
	cloneFlagRegistry,
	commandDefinitionInternal,
	createCommandNode,
	childEntriesOf,
	registerFlag,
} from "./node.ts";
import type { AddedChild, CommandAction, CommandNode, ExtensionRegistration } from "./node.ts";
import { CORE_COMMAND_KEYS, extraEntries, snapshotCommand } from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";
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
	/** The file `defineCommand()` was called in, known only while `crust build` prepares a Command Snapshot. */
	readonly source?: string;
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
	"recipe"
>;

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
	// Read here, with this call still on the stack, and only from source: a bundler folds the
	// conditional, so a built CLI reads no stack.
	return createCommandDefinition(
		name,
		args,
		typeof __CRUST_BUILT__ === "undefined" ? definingFile() : undefined,
	);
}

/**
 * The file that called `defineCommand()`, for the command tree `crust build` prints. Read from
 * the stack, so only while a Command Snapshot is prepared; a module is not asked for its exports,
 * which would run it, or wait on an entry that is still loading.
 */
function definingFile(): string | undefined {
	if (!process.env[SNAPSHOT_PATH_ENV]) {
		return undefined;
	}
	// oxlint-disable-next-line typescript/unbound-method -- kept only to put it back, never called here
	const prepare = Error.prepareStackTrace;
	const holder = { stack: "" };
	try {
		Error.prepareStackTrace = (_error, sites) => sites[0]?.getFileName();
		Error.captureStackTrace(holder, defineCommand);
		// Read before the formatter is put back: Node formats a stack when it is first read.
		// A frame without a file, such as one in eval, leaves nothing to name.
		return holder.stack || undefined;
	} finally {
		Error.prepareStackTrace = prepare;
	}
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
function createCommandDefinition(
	name: string,
	args: CommandArgs,
	source?: string,
): CommandDefinition {
	const [config, recipe]: readonly [CommandConfig & { readonly version?: unknown }, CommandRecipe] =
		startsWithRecipe(args) ? [{}, args[0]] : args;
	if (typeof __CRUST_BUILT__ === "undefined") {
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
	const internal: CommandDefinitionInternal =
		typeof __CRUST_BUILT__ === "undefined" && source !== undefined
			? { name, recipe, meta, source }
			: { name, recipe, meta };
	const { aliases: _aliases, ...renamedMeta } = meta;
	// Aliases are a type-only phantom here; the overloads restate the configured ones.
	const named = <const DefName extends string>(
		defName: DefName,
		definitionMeta: Omit<CommandMeta, "name">,
	): CommandDefinition<DefName, readonly []> => {
		return Object.freeze({
			name: defName,
			as: <const NewName extends string>(newName: NewName) => {
				if (typeof __CRUST_BUILT__ === "undefined") {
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
	"_types" | "_state" | "_stateIn" | "_stateSink" | "run" | "execute" | "snapshot"
>;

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
	// The annotations state the variance TypeScript would otherwise measure by comparing every
	// member of the class on the first `.command()` or `defineCommand()`.
	in out Flags extends FlagsDef = NoKeys,
	in out A extends ArgsDef = [],
	// Context proof is invariant: a completed holder must not masquerade as an empty root.
	in out Ctx extends ContextMap = NoKeys,
	// `Tree` and `Facts` stay unannotated. With `Tree` annotated, an app with an action is no
	// longer assignable to a bare `Crust`. `Facts` is not covariant (`out` is an error), and
	// `in out` would reject assignments that comparing the members accepts.
	Tree extends object = NoKeys,
	in out CtxFlags extends FlagsDef = NoKeys,
	Facts extends AnyBuilderFacts = BuilderFacts,
	out Result = void,
	const out Meta extends RootCommandMeta | undefined = NoKeys,
	in out Caps extends "app" | "recipe" = "app",
> {
	/** @internal — not `private`: declaration emit erases private member types, dropping the proof from dist. */
	declare readonly _contextProof: StateSink<
		[Flags, A, Ctx, CtxFlags, Facts["demands"], ActionDepsOf<Facts>, Caps]
	>;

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
			state: Crust<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Meta, Caps>["_state"],
		): void;
	}["bivariant"];
	// Read by `run()` and `at()` only; the method keeps the sink's `in` out of the class's variance.
	/** @internal */
	declare readonly _stateSink: {
		bivariant(
			sink: StateSink<Crust<Flags, A, Ctx, Tree, CtxFlags, Facts, Result, Meta, Caps>["_state"]>,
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
		name: string &
			(NoKeys extends Meta ? unknown : { readonly FIX_ROOT_META: "This root requires metadata" }),
	);
	constructor(
		name: string,
		meta: Meta &
			(
				| undefined
				| (RootCommandMeta & {
						[K in Exclude<keyof Meta, RootMetaKey>]: never;
				  })
			),
	);

	constructor(name: string, ...metadata: [meta?: RootCommandMeta | undefined]) {
		const meta: RootCommandMeta = metadata[0] ?? {};
		if (typeof __CRUST_BUILT__ === "undefined") {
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
	// `StateReceiver`; extend keeps a this-bound phantom. Their results spell out `Crust<…>`:
	// a wrapper alias costs another instantiation on every call.
	flags<const F extends FlagsInput, State extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<State>,
		flags: F & FlagRecordErrors<F>,
	): Crust<
		State["flags"] & DefinedFlags<F>,
		State["args"],
		State["ctx"],
		State["tree"],
		State["ctxFlags"],
		State["facts"],
		State["result"],
		State["meta"],
		State["caps"]
	>;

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
	): Crust<
		State["flags"],
		AppendedArgs<State["args"], NewA>,
		State["ctx"],
		State["tree"],
		State["ctxFlags"],
		State["facts"],
		State["result"],
		State["meta"],
		State["caps"]
	>;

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
		contextRuntimeIn(demands)?.installFlags(cloned.node, demands);
		return cloned;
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
		const instances = inputs.map(definingOf);
		// Positional by design: providers reach only this node and children added
		// afterwards (flag scoping; see definition.test.ts). Extension `.provide()`
		// differ deliberately: they are application-wide, applied to every command at preparation.
		const cloned = this.clone({
			...cloneFlagRegistry(this.node),
			contexts: [...this.node.contexts, ...instances.map((instance) => ({ instance }))],
			providedContexts: [...this.node.providedContexts, ...instances],
		});
		contextRuntimeIn(instances)?.provide(this.node, cloned.node, instances);
		return cloned;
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
			ValidateAddedDeps<State, Ds> &
			DefinitionDescendantValuesBrand<Ds, State["facts"]["demands"]>
	): Crust<
		State["flags"],
		State["args"],
		State["ctx"],
		State["tree"] & DefinitionsTree<Ds>,
		State["ctxFlags"],
		AddedFacts<State, Ds>,
		State["result"],
		State["meta"],
		State["caps"]
	>;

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
	): Crust<
		State["flags"],
		State["args"],
		State["ctx"],
		State["tree"] &
			DefinitionsTree<
				readonly [CommandDefinition<N, readonly [], ShapeOfBuilder<B>, DepsOfBuilder<B>>],
				State["ctxFlags"]
			>,
		State["ctxFlags"],
		AddedFacts<
			State,
			readonly [CommandDefinition<N, readonly [], ShapeOfBuilder<B>, DepsOfBuilder<B>>]
		>,
		State["result"],
		State["meta"],
		State["caps"]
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
	): Crust<
		State["flags"],
		State["args"],
		State["ctx"],
		State["tree"] &
			DefinitionsTree<
				readonly [CommandDefinition<N, AliasesOf<C>, ShapeOfBuilder<B>, DepsOfBuilder<B>>],
				State["ctxFlags"]
			>,
		State["ctxFlags"],
		AddedFacts<
			State,
			readonly [CommandDefinition<N, AliasesOf<C>, ShapeOfBuilder<B>, DepsOfBuilder<B>>]
		>,
		State["result"],
		State["meta"],
		State["caps"]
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
		if (typeof __CRUST_BUILT__ === "undefined") {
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
	// `run()` and `at()` read the state off `this`, as the builder methods do (see `BuilderState`).
	// A builder union must be rejected, not typed by its least restrictive branch: `State` is
	// inferred from `_stateSink` alone (see `StateSink`), so a branch fails `_state` or `_stateIn`.
	run<
		const Path extends ReadonlyArray<string>,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: RunWithoutInputThis<
			CommandShapeAt<StateAppShape<State>, Path>,
			{
				readonly _state: NoInfer<State>;
				readonly _stateIn: (state: NoInfer<State>) => void;
				readonly _stateSink: (sink: StateSink<State>) => void;
				readonly _types: { readonly caps: "app" };
			}
		>,
		path: KnownCommandPath<Path, State["tree"]>,
	): Promise<ShapeRunOutcome<CommandShapeAt<StateAppShape<State>, Path>>>;
	run<
		const Path extends ReadonlyArray<string>,
		State extends BuilderState = ExplicitTypeArgumentsError,
		// Resolving the shape once here keeps contextual typing of a literal `input` from
		// re-walking the whole tree on every pass.
		S extends CommandShapeAt<StateAppShape<State>, Path> = CommandShapeAt<
			StateAppShape<State>,
			Path
		>,
		const Input extends RunInput<S> | OmittableRunInput<S> = RunInput<S>,
	>(
		// The reverse check also rejects explicit subtypes that narrow results or add flags.
		this: [CommandShapeAt<StateAppShape<State>, Path>] extends [S]
			? {
					readonly _state: NoInfer<State>;
					readonly _stateIn: (state: NoInfer<State>) => void;
					readonly _stateSink: (sink: StateSink<State>) => void;
					readonly _types: { readonly caps: "app" };
				}
			: never,
		path: KnownCommandPath<Path, State["tree"]>,
		input: CheckedRunInput<S, Input> | OmittableRunInput<S>,
		options?: InvocationOptions<ShapeEvent<S>>,
	): Promise<ShapeRunOutcome<S>>;
	run<
		const Path extends ReadonlyArray<string>,
		const Input,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: {
			readonly _state: NoInfer<State>;
			readonly _stateIn: (state: NoInfer<State>) => void;
			readonly _stateSink: (sink: StateSink<State>) => void;
			readonly _types: { readonly caps: "app" };
		},
		path: KnownCommandPath<Path, State["tree"]>,
		input: Input,
		// Validate after inference: a recursive Input intersection exhausts contextual typing
		// even for a broad string supplied to a simple choice flag. Check the whole
		// input union so a valid branch cannot hide an invalid one.
		...validation: [Input] extends [
			CompatibleRunInput<CommandShapeAt<StateAppShape<State>, NoInfer<Path>>, Input>,
		]
			? readonly [
					options?: InvocationOptions<
						ShapeEvent<CommandShapeAt<StateAppShape<State>, NoInfer<Path>>>
					>,
				]
			: readonly [invalidInput: never]
	): Promise<ShapeRunOutcome<CommandShapeAt<StateAppShape<State>, Path>>>;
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
	at<
		const Path extends ReadonlyArray<string>,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: {
			readonly _state: NoInfer<State>;
			readonly _stateIn: (state: NoInfer<State>) => void;
			readonly _stateSink: (sink: StateSink<State>) => void;
			readonly _types: { readonly caps: "app" };
		},
		path: KnownCommandPath<Path, State["tree"]>,
	): CommandHandle<CommandShapeAt<StateAppShape<State>, Path>>;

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
				...(contextRuntimeIn(parent.demands)?.demandedFactories(parent.demands) ?? []),
			];
		}
		child.node.contexts = parent.contexts.map((context) => ({ ...context }));

		const configured = internal.recipe(child);
		if (typeof __CRUST_BUILT__ === "undefined" && configured.lineage !== child.lineage) {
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

		// The recipe's builder is this call's own, and preparing the child copies it before any change.
		const childNode: CommandNode = { ...configured.node, meta: { name, ...internal.meta } };

		contextRuntimeIn(childNode.demands)?.validateAvailability(
			childNode.contexts.map(({ instance }) => instance),
			childNode.demands,
		);

		return childNode;
	}

	/** Shared runtime body of `Crust.run` and `CommandHandle.run`. */
	private static async runAt(
		node: CommandNode,
		path: ReadonlyArray<string>,
		args: ReadonlyArray<unknown>,
	): Promise<ShapeRunOutcome<CommandShape>> {
		// SAFETY: the public overloads constrain structured input to this runtime value union.
		const input = (args[0] ?? {}) as RunInputPayload;
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `run` and bound `handle.run` forward erased argument lists; their public signatures constrain this slot to options for the selected command's event type.
		const options = args[1] as InvocationOptions | undefined;
		// Programmatic calls capture failures and never change process status.
		return await runInvocation(node, { path, input }, options, Crust.materialize);
	}
}
