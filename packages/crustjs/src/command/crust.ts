import type { StandardSchema } from "@crustjs/utils/schema";

import { definingOf } from "../api/context-keys.ts";
import type {
	AnyContextFactory,
	ContextBag,
	AnyContextInstance,
	ContextValue,
	ContextMap,
	ContextsOutput,
} from "../api/context.ts";
import type { AnyExtension, ExtensionData, UsedContexts, UseSource } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { OutputDeclaration, OutputSchema } from "../parsing/schema.ts";
import {
	flagRecordEntries,
	isBareToken,
	normalizeArg,
	toFlagsRecord,
} from "../parsing/spellings.ts";
import { validateCommandSections } from "../sections.ts";
import type {
	ArgsDef,
	CommandExtras,
	CommandMeta,
	CommandSectionInput,
	FlagsDef,
	InferArgs,
	InferFlags,
	InvocationIO,
	NoKeys,
} from "../types.ts";
import type { AppendArgsErrors } from "../validation/args.brands.ts";
import type { AliasesOf, CommandConfigBrand } from "../validation/commands.brands.ts";
import type {
	DeclaredDepsOf,
	KnownContextInstances,
	DeclaredDependencyValuesBrand,
	ValidateContextDeps,
	ValidateContextNames,
} from "../validation/contexts.brands.ts";
import type { FlagRecordErrors, FlagsInput, DefinedFlags } from "../validation/flags.brands.ts";
import type {
	AnyBuilder,
	Outstanding,
	CommandScope,
	ProvidedDescendantValuesBrand,
	TreeWithRecursiveFlags,
	ActionEvents,
	EntryReadiness,
	AppShape,
	BuilderFacts,
	AnyBuilderFacts,
	ProvidersOf,
	ActionReturnOf,
	BeforePrint,
	PrintedFacts,
	ActionReturn,
	DeclarationBrand,
	DeclaredResultBrand,
	ActionReturnBrand,
	AppendedArgs,
	AfterUse,
	AfterProvide,
	AfterAction,
	AfterOutput,
	AfterExtend,
	ExtendValidation,
	DefinitionsTree,
	AddedRequirements,
	DefinitionDescendantValuesBrand,
	ValidateAddedDeps,
	BuilderState,
	StateReceiver,
	StateSink,
	ExplicitTypeArgumentsError,
	BuilderFromState,
	DefinedRootMetaKeys,
} from "./crust-types.ts";
import type { CommandDeclaration } from "./declaration.ts";
import { groupHandle } from "./group.ts";
import type { GroupBuilder, CommandGroupBuilder, FlagGroupBuilder, GroupHandles } from "./group.ts";
import type { RootBuilder, BuilderIdentity } from "./invocation.ts";
import { Builder, SNAPSHOT_PATH_ENV } from "./invocation.ts";
import {
	childEntriesOf,
	commandDefinitionInternal,
	createCommandNode,
	registerFlag,
} from "./node.ts";
import type { AddedChild, CommandAction, CommandNode, CommandPrinter } from "./node.ts";
import type { CommandSnapshot } from "./snapshot.ts";
import type { CommandShape, CommandTree, commandProviders, commandScope } from "./typed-run.ts";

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
	flags: InferFlags<F>;
	/** Lazy Context values available on this command path. */
	ctx: ContextBag<Ctx>;
	/**
	 * Aborted when the caller cancels the invocation (`execute(app, { signal })`,
	 * `run(app, path, input, { signal })`, the first `SIGINT` or `SIGTERM` under `execute()`, or a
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
	 * Set the invocation's exit code when the action completes. Only integers from 0 to 255
	 * are valid; other values throw. The action carries on and the last call wins. To stop,
	 * `return` or `throw`. A thrown value can specify its own `exitCode` from 1 to 255.
	 */
	exitCode: (code: number) => void;
}

/** Static command metadata, including keys packages add through CommandExtras. */
export interface CommandConfig extends Omit<CommandMeta, "name" | "sections"> {
	/** Plain-text sections rendered after built-in command documentation. */
	readonly sections?: ReadonlyArray<CommandSectionInput> | undefined;
}

/** Metadata keys an Extension may require of the entry command. */
export type RootCommandMeta = Omit<CommandConfig, "aliases" | "hidden" | "deprecated">;

type CommandDefinitionInternal = CommandDeclaration;

type CommandInputShape<S extends CommandShape> = {
	readonly args: S["args"];
	readonly flags: S["flags"];
	readonly providers: S[typeof commandProviders];
	readonly scope: S[typeof commandScope];
	readonly children: {
		[K in keyof S["children"]]: S["children"][K] extends CommandShape
			? CommandInputShape<S["children"][K]>
			: never;
	};
};

type DefinitionEvidence<Aliases, Shape extends CommandShape, Deps> = CommandDefinitionInternal & {
	readonly _aliases?: Aliases;
	readonly _shape?: Shape;
	readonly _deps?: Deps;
	readonly providerProof?: StateSink<[Shape[typeof commandProviders], Shape[typeof commandScope]]>;
	readonly proof?: [Shape] extends [never]
		? unknown
		: string extends keyof Shape["flags"] | keyof Deps
			? unknown
			: StateSink<[CommandInputShape<Shape>, Deps]>;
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
	readonly [commandDefinitionInternal]: DefinitionEvidence<Aliases, Shape, Deps>;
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

/** A command accepted by `.add()`. Erased definitions are checked at preparation. */
export interface ChildCommandDefinition extends AnyCommandDefinition {
	/** @internal */
	readonly _placement?: "root or child";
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
const spellingIndexes = /* @__PURE__ */ new WeakMap<AddedChild, Set<string>>();

function takeSpellingIndex(node: CommandDeclaration): Set<string> {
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
	parent: CommandDeclaration,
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

/** Define a command. The same immutable definition can be run directly or added to a parent. */
export function defineCommand<const Name extends string>(name: Name): CommandBuilder<Name>;
export function defineCommand<
	const Name extends string,
	const Meta extends CommandConfig | undefined,
>(
	name: Name,
	meta: Meta & CommandConfigBrand<Meta>,
): CommandBuilder<Name, NoKeys, [], NoKeys, NoKeys, BuilderFacts, void, Meta>;

export function defineCommand(name: string, config: CommandConfig = {}): AnyBuilder {
	if (typeof __CRUST_BUILT__ === "undefined") {
		checkCommandName(name, config.aliases);
	}
	const { sections, ...rest } = config;
	const meta: CommandMeta = { ...rest, name };
	if (meta.aliases) {
		meta.aliases = [...meta.aliases];
	}
	if (meta.examples) {
		meta.examples = [...meta.examples];
	}
	if (sections) {
		meta.sections = validateCommandSections(name, sections);
	}
	const source = typeof __CRUST_BUILT__ === "undefined" ? definingFile() : undefined;
	return new CommandBuilder<string>(name, source ? { meta, source } : { meta });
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

/** A command ready for invocation, with its specific command types erased. */
export type AnyCrust = RootBuilder &
	Pick<
		CommandBuilder<
			string,
			FlagsDef,
			ArgsDef,
			Record<string, ContextValue>,
			CommandTree,
			AnyBuilderFacts,
			unknown,
			CommandConfig | undefined
		>,
		"_types" | "_state" | "_stateIn" | "_stateSink"
	>;

/** A deferred definition can be attached, renamed or run, but its body is complete. */
export interface DeferredCommand<
	Name extends string,
	Aliases extends ReadonlyArray<string>,
	B extends AnyBuilder,
>
	extends
		BuilderIdentity,
		CommandDefinition<
			Name,
			Aliases,
			Exclude<B[typeof commandDefinitionInternal]["_shape"], undefined>,
			DeclaredDepsOf<B>
		> {
	as<const N extends string>(name: N): DeferredCommand<N, readonly [], B>;
	/** @internal */
	readonly _placement: B["_placement"];
	/** @internal */
	readonly _state: B["_state"];
	/** @internal */
	readonly _stateIn: B["_stateIn"];
	/** @internal */
	readonly _stateSink: B["_stateSink"];
	/** @internal */
	readonly _readiness: B extends unknown
		? EntryReadiness<
				Name,
				B["_state"]["tree"],
				B["_state"]["facts"],
				B["_state"]["flags"],
				B["_state"]["args"],
				B["_state"]["meta"]
			>
		: never;
	readonly _types: B["_types"];
}

/** Build an immutable command tree. Each call returns a new builder with its own inferred shape. */
export class CommandBuilder<
	const Name extends string = string,
	in out Flags extends FlagsDef = NoKeys,
	in out A extends ArgsDef = [],
	in out Ctx extends ContextMap = NoKeys,
	Tree extends object = NoKeys,
	Facts extends AnyBuilderFacts = BuilderFacts,
	out Result = void,
	const Meta extends CommandConfig | undefined = NoKeys,
> extends Builder<
	DefinitionEvidence<
		AliasesOf<Meta>,
		// Spell out CommandShape here. Storing the private AppShape alias in an attached
		// tree makes consumers' exported declarations depend on internal chunks (TS2883).
		CommandShape<
			A,
			Flags,
			TreeWithRecursiveFlags<Tree, Facts["recursiveFlags"]>,
			Result,
			ProvidersOf<Facts>,
			ActionEvents<Facts>,
			Outstanding<Facts>,
			CommandScope<Facts, Ctx>,
			keyof Meta & keyof CommandExtras extends never ? never : Meta
		>,
		Outstanding<Facts>
	>
> {
	/** @internal — not private: declaration emit erases private member types, dropping the proof. */
	declare readonly _contextProof: StateSink<[Flags, A, Ctx, Facts["demands"], Facts["required"]]>;
	/** @internal */
	declare readonly _readiness: EntryReadiness<Name, Tree, Facts, Flags, A, Meta>;
	/** @internal Only a definite registration rules out a child placement. */
	declare readonly _placement: Facts["rootOnly"] extends true
		? "root only: install entry-only Extensions on the host"
		: "root or child";
	/** @internal — builder state read through `this` so method signatures never name class parameters. */
	declare readonly _state: {
		readonly name: Name;
		readonly flags: Flags;
		readonly args: A;
		readonly ctx: Ctx;
		readonly tree: Tree;
		readonly facts: Facts;
		readonly result: Result;
		readonly meta: Meta;
	};
	// A method signature is bivariant, so this adds no variance to the class itself.
	/** @internal */
	declare readonly _stateIn: {
		bivariant(
			state: CommandBuilder<Name, Flags, A, Ctx, Tree, Facts, Result, Meta>["_state"],
		): void;
	}["bivariant"];
	// Read by `run()` and `at()` only; the method keeps the sink's `in` out of the class's variance.
	/** @internal */
	declare readonly _stateSink: {
		bivariant(
			sink: StateSink<CommandBuilder<Name, Flags, A, Ctx, Tree, Facts, Result, Meta>["_state"]>,
		): void;
	}["bivariant"];

	/** Supported type-level seam exposing the application's inferred command types. */
	declare readonly _types: {
		flags: Flags;
		args: A;
		ctx: Ctx;
		tree: AppShape<A, Flags, Tree, Result, Facts, Ctx, Meta>["children"];
		shape: AppShape<A, Flags, Tree, Result, Facts, Ctx, Meta>;
		readonly rootMeta: Meta;
	};

	readonly name: Name;

	constructor(name: Name, declaration: CommandDeclaration) {
		super(declaration);
		this.name = name;
	}

	private clone(overrides: Partial<CommandDeclaration>): this {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- All fluent signatures describe the same runtime builder; only its phantom type state changes.
		return new CommandBuilder(this.name, {
			...this[commandDefinitionInternal],
			...overrides,
		}) as this;
	}

	/** Change the command name, dropping aliases that belong to the original name. */
	as<const N extends string>(
		name: N,
	): CommandBuilder<N, Flags, A, Ctx, Tree, Facts, Result, Omit<Meta, "aliases">>;
	as(name: string): AnyBuilder {
		if (typeof __CRUST_BUILT__ === "undefined") {
			checkCommandName(name);
		}
		const data = this[commandDefinitionInternal];
		const { aliases: _aliases, ...rest } = data.meta;
		return new CommandBuilder<string>(name, { ...data, meta: { ...rest, name } });
	}

	/** Delay synchronous declaration work until this command's body is needed. */
	defer<B extends AnyBuilder>(
		configure: (command: this) => B & { readonly name: Name },
	): DeferredCommand<
		Name,
		AliasesOf<Meta>,
		// A callback that only throws infers never. Keep the existing inputs and open the
		// event type instead of erasing this branch of the tree.
		[B] extends [never]
			? CommandBuilder<
					Name,
					Flags,
					A,
					Ctx,
					Tree,
					Omit<Facts, "output"> & { readonly output: undefined },
					never,
					Meta
				>
			: B
	>;
	defer(configure: (command: this) => AnyBuilder): object {
		let ready: CommandDeclaration | undefined;
		let expanding = false;
		return this.clone({
			expand: () => {
				if (ready) {
					return ready;
				}
				if (expanding) {
					throw new TypeError(`Recursive declaration of command "${this.name}"`);
				}
				expanding = true;
				try {
					// A unique metadata object marks this expansion's lineage. All fluent
					// methods preserve it, except .as(), which would invalidate routing.
					const meta = { ...this[commandDefinitionInternal].meta };
					const result = configure(this.clone({ meta }));
					const body = result?.[commandDefinitionInternal];
					if (typeof __CRUST_BUILT__ === "undefined" && (body?.meta !== meta || body.expand)) {
						throw new CrustError(
							"DEFINITION",
							`Command "${this.name}" must return the same command builder it received in .defer()`,
							{ subject: "command", name: this.name, reason: "foreign-command-builder" },
						);
					}
					ready = body;
					return body;
				} finally {
					expanding = false;
				}
			},
		});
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
	 * @returns A new command with the given flags
	 */
	// Combined union signatures can lose rest-tuple inference. Registration inputs
	// (use/provide/add) default to never to reject that fallback without mapping the
	// receiver. flags/args/add reject differing builder states through
	// `StateReceiver`; extend keeps a this-bound phantom. Their results spell out `CommandBuilder<…>`:
	// a wrapper alias costs another instantiation on every call.
	flags<const F extends FlagsInput, State extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<State>,
		flags: F & FlagRecordErrors<F>,
	): CommandBuilder<
		State["name"],
		State["flags"] & DefinedFlags<F>,
		State["args"],
		State["ctx"],
		State["tree"],
		State["facts"],
		State["result"],
		State["meta"]
	>;

	flags(record: FlagsInput): AnyBuilder {
		const entries = flagRecordEntries(record);
		const previous = this[commandDefinitionInternal].flags;
		if (typeof __CRUST_BUILT__ === "undefined") {
			// Use the parser's spelling registry for diagnostics, including exclusive members.
			const node = createCommandNode(this.name);
			for (const [name, def] of Object.entries(previous ?? {})) {
				registerFlag(node, name, def, "local");
			}
			for (const [name, def] of entries) {
				registerFlag(node, name, def, "local");
			}
			return this.clone({ flags: node.localFlags });
		}
		return this.clone({ flags: toFlagsRecord(entries, previous) });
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
	 * @returns A new command with the combined args
	 */
	args<const NewA extends ArgsDef, State extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<State>,
		...defs: NewA & AppendArgsErrors<State["args"], NewA>
	): CommandBuilder<
		State["name"],
		State["flags"],
		AppendedArgs<State["args"], NewA>,
		State["ctx"],
		State["tree"],
		State["facts"],
		State["result"],
		State["meta"]
	>;

	args(...defs: ArgsDef): AnyBuilder {
		const previous = this[commandDefinitionInternal].args;
		const args = defs.map(normalizeArg);
		return this.clone({ args: previous ? previous.concat(args) : args });
	}

	/**
	 * Declare Contexts this command consumes without supplying their values.
	 * Factory references are retained while setup stays lazy. An Extension, or
	 * Extension factory, stands for the Contexts that Extension provides. `ctx` gains these
	 * Contexts only: to read one their setup uses, name it too. This command parses
	 * the flags they own, including transitive setup dependencies.
	 */
	use<const Us extends readonly [UseSource, ...Array<UseSource>] = never>(
		...sources: Us & DeclaredDependencyValuesBrand<UsedContexts<Us>, Facts["providers"]>
	): AfterUse<Name, Flags, A, Ctx, Tree, Facts, Result, Us, Meta>;

	use(...sources: ReadonlyArray<UseSource>): AnyBuilder {
		const demands: Array<AnyContextInstance | AnyContextFactory> = [];
		const extensions: Array<CommandNode["usedExtensions"][number]> = [];
		for (const source of sources) {
			if ("contextName" in source) {
				demands.push(definingOf(source));
				continue;
			}
			// Resolve a factory against the effective Extension instance at placement.
			if (typeof source === "function") {
				extensions.push({ id: source.id });
				continue;
			}
			// An instance is matched by its defining id, as `.extend()` registers it, and its
			// provided instances are demanded as given, so `.of()` values need no dependencies.
			extensions.push(definingOf(source));
		}
		const data = this[commandDefinitionInternal];
		return this.clone({
			demands: [...(data.demands ?? []), ...demands],
			usedExtensions: [...(data.usedExtensions ?? []), ...extensions],
		});
	}

	/**
	 * Supply Contexts to this command and its descendants. Only .use() declares reads.
	 * Supply order does not matter; a child may also supply its own local value.
	 */
	provide<const Cs extends ReadonlyArray<AnyContextInstance> = never>(
		...instances: Cs &
			KnownContextInstances<Cs> &
			ValidateContextNames<Facts["providers"], Cs> &
			ValidateContextDeps<Facts["providers"], Cs, string> &
			DeclaredDependencyValuesBrand<Facts["required"], ContextsOutput<NoInfer<Cs>>> &
			ProvidedDescendantValuesBrand<Tree, Facts, NoInfer<Cs>>
	): AfterProvide<Name, Flags, A, Ctx, Tree, Facts, Result, Cs, Meta>;

	provide(...inputs: ReadonlyArray<AnyContextInstance>): AnyBuilder {
		return this.clone({
			providedContexts: [
				...(this[commandDefinitionInternal].providedContexts ?? []),
				...inputs.map(definingOf),
			],
		});
	}

	/**
	 * Declare the result type before or after `.action()`. A Standard Schema validates the
	 * awaited return value (`undefined` without an action); `run()` receives the transformed
	 * output. Rejection fails with `OUTPUT`. Extension handlers bypass validation.
	 * A Standard Typed declaration without `validate` checks types only and cannot transform.
	 * Tooling sees `output` and any JSON Schema. Declaring a result does not print it.
	 */
	result<S extends StandardSchema>(
		this: BeforePrint<Facts>,
		schema: S & ActionReturnBrand<ActionReturnOf<Facts>, S>,
	): AfterOutput<Name, Flags, A, Ctx, Tree, Facts, S, Meta>;

	// A separate signature, so a generic `S extends StandardSchema` resolves without the
	// declaration rules. A union of a validating schema and a declaration matches neither.
	result<S extends OutputDeclaration>(
		this: BeforePrint<Facts>,
		schema: S & DeclarationBrand<ActionReturnOf<Facts>, S>,
	): AfterOutput<Name, Flags, A, Ctx, Tree, Facts, S, Meta>;

	result(schema: OutputSchema): AnyBuilder {
		return this.clone({ outputSchema: schema });
	}

	/**
	 * Set or replace the action. After `.result(schema)`, return the schema's input type.
	 * An async generator sends each yield to the Renderer and `onEvent`. `run()` and
	 * `runCommand()` collect yields in `events`. The generator’s return value is the result.
	 */
	// Keeps class parameters: it runs once per builder, and on a builder union `ctx` must stay
	// the union of every branch's Contexts, which a single inferred `State` cannot express.
	action<R extends ActionReturn<Facts>>(
		this: BeforePrint<Facts> & DeclaredResultBrand<Facts, R>,
		action: (ctx: NoInfer<CrustCommandContext<A, Flags, Ctx>>) => R,
	): AfterAction<Name, Flags, A, Ctx, Tree, Facts, R, Meta>;

	action(action: (ctx: CrustCommandContext<A, Flags, Ctx>) => ActionReturn<Facts>): AnyBuilder {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the node stores every action under the erased context; dispatch builds each action's `ctx` from the same definitions that type it here.
		return this.clone({ run: action as CommandAction });
	}

	/**
	 * Present the completed action's validated result unless a Renderer handles it.
	 * Return text for one stdout line, or write directly to the supplied stdout.
	 * Piping alone does not select a different Renderer.
	 */
	print(
		this: Facts["output"] extends { readonly stage: "action" | "print" }
			? unknown
			: { readonly FIX_PRINT: "Define an action before .print()" },
		printer: CommandPrinter<Result, A, Flags>,
	): CommandBuilder<Name, Flags, A, Ctx, Tree, PrintedFacts<Facts>, Result, Meta>;

	print(printer: CommandPrinter<Result, A, Flags>): AnyBuilder {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- As for the action, dispatch supplies the same node's validated inputs and result.
		return this.clone({ print: printer as CommandPrinter });
	}

	/**
	 * Register Extensions in order. Required root metadata and duplicate literal ids
	 * are checked here. Extension hooks and commands can depend on later supplies.
	 */
	// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- `_Union` is a phantom bound to `this`: builders in a union then have different type-parameter lists, so TypeScript refuses to merge their `extend` signatures, a merge that loses the rest tuple's inference.
	extend<const Es extends ReadonlyArray<AnyExtension>, _Union extends this = never>(
		...extensions: Es & ExtendValidation<Es, Tree, Facts, Meta>
	): AfterExtend<Name, Flags, A, Ctx, Tree, Facts, Result, Es, Meta>;

	extend(...inputs: ReadonlyArray<AnyExtension<DefinedRootMetaKeys<Meta>>>): AnyBuilder {
		const registrations = inputs.map(
			(input) =>
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `AnyExtensionData` omits dependency-specific hooks and handlers; `createExtension` seals a full `ExtensionData`, and `.extend()` has checked the handle's attachment requirements before storing it.
				definingOf(input) as ExtensionData,
		);
		const extensions = [...(this[commandDefinitionInternal].extensions ?? []), ...registrations];
		if (typeof __CRUST_BUILT__ === "undefined") {
			const ids = new Set<string>();
			for (const extension of extensions) {
				const { id } = extension;
				if (ids.has(id)) {
					throw new CrustError("DEFINITION", `Extension id "${id}" is already registered`, {
						subject: "extension",
						name: id,
						reason: "duplicate-id",
					});
				}
				ids.add(id);
			}
		}
		return this.clone({ extensions });
	}

	/**
	 * Attach commands under their declared names (use `.as(name)` to rename).
	 * Keep entry-only Extensions on the host, not on the attached commands.
	 *
	 * Sibling names and aliases are checked immediately. Use `await snapshot(app)`
	 * to validate the full tree without running Command Actions.
	 */
	add<
		const Ds extends ReadonlyArray<ChildCommandDefinition> = never,
		State extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<State>,
		...definitions: Ds &
			ValidateAddedDeps<State, Ds> &
			DefinitionDescendantValuesBrand<Ds, State["facts"]["demands"]>
	): CommandBuilder<
		State["name"],
		State["flags"],
		State["args"],
		State["ctx"],
		State["tree"] & DefinitionsTree<Ds>,
		State["facts"] & AddedRequirements<State, Ds>,
		State["result"],
		State["meta"]
	>;

	add(...definitions: ReadonlyArray<AnyCommandDefinition>): AnyBuilder {
		const data = this[commandDefinitionInternal];
		let head = data.addedChildren;
		for (const definition of definitions) {
			head = {
				name: definition.name,
				meta: definition[commandDefinitionInternal].meta,
				next: head,
				definition,
			};
		}
		if (typeof __CRUST_BUILT__ === "undefined") {
			checkSiblingNames(data, head, definitions);
		}
		return this.clone({ addedChildren: head });
	}

	/**
	 * List the commands or the flags a block registers under one heading in help and the other
	 * documentation surfaces. The block's first call decides: `g.add()` makes a
	 * command group, `g.flags()` a flag group, and the other kind is then a compile error. Blocks
	 * do not nest. A group changes documentation only, never routing, parsing, or types; the
	 * parent decides it, so one definition can sit in different groups under different parents.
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
			if (typeof __CRUST_BUILT__ === "undefined") {
				throw new CrustError(
					"DEFINITION",
					`Group "${title}" block must return the group builder it received or one its calls returned`,
					{ subject: "command", name: this.name, reason: "foreign-group-handle" },
				);
			}
			throw new Error(`Invalid group "${title}"`);
		}
		const { builder, group } = entry;
		const names = "commands" in group ? group.commands : group.flags;
		if (names.length === 0) {
			return builder;
		}
		return builder.clone({ groups: [...(builder[commandDefinitionInternal].groups ?? []), group] });
	}
}
