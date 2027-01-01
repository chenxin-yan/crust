import type { JsonValue } from "@crustjs/utils/json";

import type {
	AnyCommandDefinition,
	ChildCommandDefinition,
	RootCommandMeta,
} from "../command/crust.ts";
import { applyExtensions } from "../command/extension-runtime.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { Diagnostic } from "../diagnostic.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import { flagRecordEntries, ownDefinition, toFlagsRecord } from "../parsing/spellings.ts";
import type {
	ArgDef,
	ArgExtras,
	Awaitable,
	CommandExtras,
	CommandMeta,
	CommandSectionInput,
	FlagDef,
	FlagExtras,
	FlagsDef,
	InferFlags,
	InvocationIO,
	MergeProviders,
	ParsedArgValue,
	ParsedFlagValue,
	CommandValues,
	ValueFlagExtras,
	ValueSource,
	NoKeys,
} from "../types.ts";
import type { DeclaredDepsOf, KnownContextInstances } from "../validation/contexts.brands.ts";
import type {
	FlagRecordErrors,
	FlagsInput,
	DefinedFlags,
	ScopedFlags,
} from "../validation/flags.brands.ts";
import type {
	IsClosedName,
	IsStaticTuple,
	IsUnion,
	UnknownKeysBrand,
	Writable,
} from "../validation/shared.ts";
import { definingOf, sealHandle } from "./context-keys.ts";
import type { Defining, DefiningOf } from "./context-keys.ts";
import type {
	AnyContextFactory,
	AnyContextInstance,
	ContextBag,
	ContextDemands,
	ContextMap,
	ContextUseFlags,
	ContextValue,
	ContextsDependencies,
	ContextsOutput,
} from "./context.ts";
import { extensionRuntimes } from "./extension-keys.ts";

/**
 * How an invocation settled; `completed` carries the command's result: the awaited
 * `.result()` schema output when declared, otherwise the Command Action's awaited
 * return value (`undefined` without an action). For an async generator, this is
 * its final return value, not its yields. `by` is the
 * id of the Extension that handled the invocation or, on `failed`, whose `onError` returned the
 * function that printed the failure (never when the selected Renderer's `error` printed it).
 */
export type InvocationOutcome =
	| { readonly status: "completed"; readonly result: unknown }
	| { readonly status: "handled"; readonly by: string }
	| { readonly status: "failed"; readonly error: unknown; readonly by?: string };

/** Authored root metadata fields an Extension may require. */
export type RootMetaKey = keyof RootCommandMeta;

type RootCommandSnapshot<K extends RootMetaKey> = CommandSnapshot & {
	// Not `Required<…>`: under `exactOptionalPropertyTypes` it keeps a declared `| undefined`.
	readonly meta: { readonly [P in K]-?: Exclude<CommandMeta[P], undefined> };
};

/** One file a build hook produces; `path` is POSIX-relative to the build output directory. */
export interface BuildFile {
	readonly path: string;
	readonly content: string | Uint8Array;
}

/** Files returned by a build hook; build tooling writes them into the build output directory. */
export type BuildArtifacts = ReadonlyArray<BuildFile>;

/** Files written for each Extension build hook, in hook execution order. */
export interface BuildReport {
	readonly extensions: ReadonlyArray<{
		readonly id: string;
		readonly files: ReadonlyArray<string>;
	}>;
}

/** Where this Extension is attached, independent of the selected command. */
export interface ExtensionScope {
	/** Canonical path including the CLI root. */
	readonly path: readonly [string, ...Array<string>];
	readonly command: CommandSnapshot;
}

/**
 * Build-time context passed to an Extension's artifact generator. It deliberately
 * carries no output directory: build tooling owns that tree, so every shipped file
 * is a returned {@link BuildFile} and the {@link BuildReport} is exact.
 */
export interface ExtensionBuildContext<MetaKeys extends RootMetaKey = never> {
	/**
	 * Frozen snapshot prepared once, before the first build hook starts; every hook receives the
	 * same one, so its sections never reflect files a build hook writes.
	 */
	readonly snapshot: RootCommandSnapshot<MetaKeys>;
	/** The Extension's placement in the shared snapshot. */
	readonly scope: ExtensionScope;
	/** Notes emitted after snapshot preparation succeeds. Throw with the reason to reject a build. */
	readonly stderr: (message: string) => void;
}

/**
 * The routed command's live input before validation and schema transforms.
 * Values come from argv or structured input, bindings, environment and defaults.
 * Invalid argv values are undefined. URLs keep their identity; JSON inputs are checked copies.
 */
export interface ExtensionInput {
	/** Bound positionals, or an empty record on a routing or argv syntax failure. */
	readonly args: Readonly<Record<string, ParsedArgValue>>;
	/** All bound flags, including command flags and those contributed by other Extensions. */
	readonly flags: Readonly<Record<string, ParsedFlagValue>>;
	/**
	 * The source of each current value, keyed by declared argument name or canonical flag name.
	 * A missing value has no entry. After a routing or argv syntax failure only recoverable
	 * argv flags have a source.
	 */
	readonly sources: {
		readonly args: Readonly<Record<string, ValueSource | undefined>>;
		readonly flags: Readonly<Record<string, ValueSource | undefined>>;
	};
}

/**
 * Readonly invocation view passed to Extension hooks.
 *
 * Commands cross this boundary as readonly, serializable
 * {@link CommandSnapshot}s — never as internal command nodes.
 *
 * Examples below assume the `tool deploy api --trace -- --dry-run` invocation.
 */
export interface ExtensionContext<
	F extends ExtensionFlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
	MetaKeys extends RootMetaKey = never,
> extends Readonly<InvocationIO> {
	/**
	 * Complete argv passed to the application, including routed command names.
	 * For typed `run()` this is the command path only; structured values are never rendered as argv.
	 */
	readonly argv: ReadonlyArray<string>;
	/**
	 * Snapshot of the application root, including Extension-contributed flags/commands.
	 */
	readonly rootCommand: RootCommandSnapshot<MetaKeys>;
	/** The command this Extension extends, and its absolute path. */
	readonly scope: ExtensionScope;
	/**
	 * Snapshot of the resolved command (after an unknown command, the last command routing matched).
	 */
	readonly command: CommandSnapshot;
	/**
	 * Canonical names from the application root through the resolved command. The root's name
	 * always comes first, so the list is never empty.
	 */
	readonly commandPath: readonly [string, ...Array<string>];
	/**
	 * Canonical names from the application root through the command added from `definition`,
	 * in the form of {@link ExtensionContext.commandPath}; `undefined` when this Extension's
	 * subtree has no command added from it. Definitions match by identity, so a `.as()` copy is a
	 * different definition. A definition added more than once resolves to its shallowest
	 * path, then the first added. Lookup expands deferred parents in that order and stops at the first match.
	 */
	readonly commandPathOf: (
		definition: AnyCommandDefinition,
	) => readonly [string, ...Array<string>] | undefined;
	/**
	 * Parses `argv` for the command at `path` (canonical names from the application root, in the
	 * form of {@link ExtensionContext.commandPath}; aliases route as on the command line) as an
	 * invocation of it would, without running it: argv, then environment fallbacks and defaults,
	 * then required-value checks and Standard Schemas. It builds only the commands on the path and
	 * runs no Extension hook, Context setup, or Command Action, so values other Extensions bind in
	 * their hooks (`bindInput`) are not applied.
	 *
	 * @throws {CrustError} `COMMAND_NOT_FOUND` for a name the path does not have, `PARSE` for a path
	 *   that does not start at the root, and the `PARSE` and `VALIDATION` errors the command's
	 *   own invocation would fail with
	 */
	readonly parseCommandArgv: (
		path: ReadonlyArray<string>,
		argv: ReadonlyArray<string>,
	) => Promise<ParsedCommandArgv>;
	/**
	 * Pre-validation values for this Extension's flags and those of the Contexts it uses.
	 * A local flag is absent below its attachment command, even if a child reuses its name.
	 * Invalid values are undefined until validation reports the error.
	 */
	readonly flags: Readonly<InferExtensionFlags<F>>;
	/** Command-wide values and sources. Re-read its fields after a binding. */
	readonly input: ExtensionInput;
	/**
	 * Aborted when the caller cancels the invocation (`execute(app, { signal })`,
	 * `run(app, path, input, { signal })`, the first `SIGINT` or `SIGTERM` under `execute()`, or a
	 * write to stdout after its reader went away); when a signal or a closed stdout cancelled it,
	 * `signal.reason.cause` is `"SIGINT"`, `"SIGTERM"`, or `"SIGPIPE"`. See `ExecuteOptions` for how the abort maps
	 * to the exit code.
	 */
	readonly signal: AbortSignal;
	/** Declared Contexts, constructed lazily on first property access. */
	readonly ctx: ContextBag<Deps>;
}

/** Text payload accepted by `bindText()`. */
export interface BindTextInput {
	readonly args?: Readonly<Record<string, string | ReadonlyArray<string> | undefined>> | undefined;
	readonly flags?: Readonly<Record<string, string | ReadonlyArray<string> | undefined>> | undefined;
}

/** Context passed to an Extension's owned-key validator during definition checks. */
export interface OwnedKeyCheckContext<Def> {
	/** The definition that set the owned key. */
	readonly definition: Def;
	readonly key: string;
	/** Command name, argument name, or canonical flag name. */
	readonly name: string;
	/** Canonical command path, e.g. `"my-cli deploy"`. */
	readonly commandPath: string;
	/** When validating a member of an exclusive flag group, the group's canonical key. */
	readonly exclusiveGroup?: string | undefined;
}

/**
 * Validates one definition that sets an Extension-owned key; throw a `DEFINITION` `CrustError` to
 * reject it. Synchronous: a returned promise is not awaited, so the definition passes and the
 * promise's rejection goes unhandled instead of being reported as a `DEFINITION` error.
 */
export type OwnedKeyValidator<Def> = (context: OwnedKeyCheckContext<Def>) => void;

/** Ownership options for one key on one definition surface. */
export interface OwnedKeyEntry<Def> {
	/** Check each definition that sets this key; runs from source and in `crust build`. */
	readonly validate?: OwnedKeyValidator<Def> | undefined;
	/** Allow multiple Extensions to co-own this key (e.g. multiple `defineConfig()` instances). */
	readonly shared?: true | undefined;
}

/** Rule accepted for one key in {@link OwnedKeysConfig}. */
export type OwnedKeyRule<Def> = true | OwnedKeyValidator<Def> | OwnedKeyEntry<Def>;

/** Keys owned on one definition surface (`args`, `flags`, or `commands`). */
export type OwnedKeySurfaceSpec<Extras, Def> = [Extract<keyof Extras, string>] extends [never]
	? Readonly<Record<string, never>>
	: {
			readonly [K in Extract<keyof Extras, string>]?: OwnedKeyRule<Def> | undefined;
		};

/**
 * Per-surface ownership declaration passed to {@link ExtensionBuilder.owns}. Each key is owned
 * only on the surfaces listed; two Extensions claiming the same key on the same surface fail with
 * `duplicate-owner` unless both mark `shared: true`.
 */
export interface OwnedKeysConfig {
	readonly args?: OwnedKeySurfaceSpec<ArgExtras, ArgDef> | undefined;
	readonly flags?: OwnedKeySurfaceSpec<FlagExtras & ValueFlagExtras, FlagDef> | undefined;
	readonly commands?: OwnedKeySurfaceSpec<CommandExtras, CommandMeta> | undefined;
}

// A conditional registration can cover a key. A rule that is always
// undefined cannot: parseOwnedSurface skips it.
type ClaimedKeys<S extends keyof OwnedKeysConfig, Rules> = Rules extends object
	? {
			[K in keyof Rules & string]: [Exclude<Rules[K], undefined>] extends [never]
				? never
				: `${S}:${K}`;
		}[keyof Rules & string]
	: never;

// Distribute before reading each surface: in a union of named configs,
// one branch may not declare that surface at all.
type ConfigClaims<C> = C extends OwnedKeysConfig
	? | ClaimedKeys<"args", C["args"]>
		| ClaimedKeys<"flags", C["flags"]>
		| ClaimedKeys<"commands", C["commands"]>
	: never;

// Inferring the rule object must not disable excess property checks on literals.
type CheckClaims<C> = {
	[S in keyof C]: S extends keyof OwnedKeysConfig
		? CheckRules<C[S], NonNullable<OwnedKeysConfig[S]>>
		: never;
};
type CheckRules<Rules, Allowed> = {
	[K in keyof Rules]: string extends K
		? unknown
		: K extends keyof Allowed
			? UnknownKeysBrand<Extract<Rules[K], OwnedKeyEntry<never>>, OwnedKeyEntry<never>>
			: never;
};

/** @internal Normalized owned-key registration stored on an Extension record. */
export interface OwnedKeyRegistration<Def> {
	readonly key: string;
	readonly validate?: OwnedKeyValidator<Def> | undefined;
	readonly shared: boolean;
}

/** @internal Per-surface owned keys stored on an Extension record. */
interface OwnedKeysData {
	readonly args: ReadonlyArray<OwnedKeyRegistration<ArgDef>>;
	readonly flags: ReadonlyArray<OwnedKeyRegistration<FlagDef>>;
	readonly commands: ReadonlyArray<OwnedKeyRegistration<CommandMeta>>;
}

type DefaultValue =
	| string
	| number
	| boolean
	| ReadonlyArray<string | number | boolean>
	| undefined;

type DefaultHint = string | ReadonlyArray<string> | undefined;

/**
 * What `bindDefaults()` accepts: values by argument and flag name, as text typed on
 * the command line. A number or boolean is taken as its text, a list is for a variadic argument or
 * repeatable flag, and `undefined` is no value.
 */
export interface ExtensionDefaults {
	readonly args?: Readonly<Record<string, DefaultValue>> | undefined;
	readonly flags?: Readonly<Record<string, DefaultValue>> | undefined;
	/**
	 * Other ways to provide a value this hook could not supply, by argument and flag name: one
	 * lowercase phrase or a list, each a step on its own, such as `set "region" in acme.config.json`
	 * or `run "acme login"`. Core shows them only when a required argument or flag is still missing
	 * at validation, after a step for the flag's `env` variables:
	 *
	 * ```text
	 * Missing required flag "--region". You can also:
	 *   - set environment variable ACME_REGION
	 *   - set "region" in acme.config.json
	 * ```
	 *
	 * Hints from every Extension are kept in defaults hook order; key an exclusive group by its own
	 * name. A hint supplies no value and leaves `ctx.input.sources` unchanged.
	 */
	readonly hints?:
		| {
				readonly args?: Readonly<Record<string, DefaultHint>> | undefined;
				readonly flags?: Readonly<Record<string, DefaultHint>> | undefined;
		  }
		| undefined;
}

/** What {@link ExtensionContext.parseCommandArgv} returns: the values the Command Action would receive. */
export interface ParsedCommandArgv {
	/** The command's canonical path, in the form of {@link ExtensionContext.commandPath}, also when `path` used an alias. */
	readonly path: readonly [string, ...Array<string>];
	readonly args: CommandValues;
	readonly flags: CommandValues;
	/**
	 * The command's snapshot, from the same projection as {@link ExtensionContext.command}:
	 * projected when first read, its children built only when read.
	 */
	readonly command: CommandSnapshot;
}

/** The context {@link ExtensionHooks.setup} receives. */
export interface ExtensionSetupContext<
	F extends ExtensionFlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
	MetaKeys extends RootMetaKey = never,
> extends ExtensionContext<F, Deps, MetaKeys> {
	/**
	 * Registers cleanup on the invocation's disposal stack, as a Context's setup does:
	 * callbacks run after `postRun` hooks, in reverse registration order together with
	 * Context disposal, including after a failure. Throws once setups have finished, except
	 * while `onError` hooks run (see {@link ExtensionHooks.onError}).
	 */
	readonly defer: (cleanup: () => void | PromiseLike<void>) => void;
}

/**
 * How one invocation's output is presented. Core decides when each kind of output happens;
 * the renderer an Extension selects with {@link ExtensionBuilder.renderer} decides how.
 * An omitted optional member keeps Core's default for it.
 */
export interface Renderer {
	/** Suppress questions for this invocation without changing terminal capabilities or granting consent. */
	readonly interactive?: false | undefined;
	/**
	 * What the Command Action or a Context wrote to `stdout`, exactly as written: `stdout(text)`
	 * arrives as `text` and a newline, `stdout.write(chunk)` as `chunk`. Default: the invocation's
	 * stdout. Pass it on with `ctx.stdout.write`, not `ctx.stdout`, which adds a newline.
	 */
	text: (chunk: string | Uint8Array) => void;
	/** What the Command Action or a Context wrote to `stderr`, as `text` receives stdout's. Default: the invocation's stderr. */
	diag: (chunk: string | Uint8Array) => void;
	/** A reported advisory. Default: its message and a newline through diag. Rendering never changes status. */
	diagnostic?(record: Diagnostic): void;
	/**
	 * The Command Action's awaited return value, after any `.result()` schema validated it, only
	 * when the invocation ran an action that completed; called before `postRun`. A throw becomes
	 * the invocation's failure. Default: ignored.
	 */
	result?(value: unknown): void;
	/**
	 * Called once when the Command Action is an `async function*`, before its first
	 * event, so `event`, `result`, and `error` know the invocation streams. A throw fails the
	 * invocation and closes the generator. Default: ignored.
	 */
	stream?(): void;
	/**
	 * Each value an async generator Command Action yields, as it is yielded and before the
	 * caller's `onEvent`. A throw fails the invocation and closes the generator. Default: ignored,
	 * so events are never printed.
	 */
	event?(value: unknown): void;
	/**
	 * A failure, in `execute()` only, at most once per invocation, after every `onError` hook saw
	 * it, in place of any function a hook returned. Cancellation skips both `onError` and `error`;
	 * cleanup failures that accompany it go to `cleanup`. If `error` throws, Core renders the original
	 * failure. Default: the function an `onError` hook returned, else Core's `Error: <message>` lines on stderr.
	 */
	error?(error: unknown): void;
	/**
	 * A cleanup failure, in `execute()` only: a Context disposal or deferred cleanup that failed
	 * after a failure was already rendered, or cleanup that failed
	 * while a cancellation unwound, once per failure: several cleanups that fail together, which
	 * arrive as a `SuppressedError` chain or an `AggregateError`, are passed one by one. The exit
	 * code is unchanged. If it throws, Core renders that cleanup failure itself. Default: Core's `Cleanup failed: <message>` lines
	 * on stderr (`Error: <message>` for an action's own cleanup during a cancellation).
	 */
	cleanup?(error: unknown): void;
}

/** Options for {@link ExtensionBuilder.handle}. */
export interface ExtensionHandleOptions {
	/**
	 * Rank before every non-eager handler, like Click's `is_eager` and argparse's help and
	 * version actions: `deploy --preview --help` shows help. Among eager handlers, the flag
	 * given first wins, so `--help --version` shows help and `--version --help` the version.
	 *
	 * @default false
	 */
	readonly eager?: boolean | undefined;
}

/** @internal A flag handler as stored on the Extension record. */
export interface ExtensionHandler<
	F extends ExtensionFlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
	MetaKeys extends RootMetaKey = never,
> {
	readonly eager: boolean;
	readonly run: (ctx: ExtensionContext<F, Deps, MetaKeys>) => Awaitable<void>;
}

type ResultPrinter = (io: Pick<InvocationIO, "stdout" | "stderr">) => Awaitable<string | void>;

/**
 * The first decision returned by an `onResult` hook wins as a whole. Supply an integer
 * exit code from 0 to 255, a fallback printer, or both. Return `undefined` instead to decline.
 */
export type ResultDecision =
	| { readonly exitCode: number; readonly print?: ResultPrinter | undefined }
	| { readonly exitCode?: number | undefined; readonly print: ResultPrinter };

export interface ExtensionHooks<
	F extends ExtensionFlagsDef = NoKeys,
	Deps extends ContextMap = NoKeys,
	MetaKeys extends RootMetaKey = never,
> {
	/**
	 * Configures the invocation's environment after routing and input binding, before any
	 * flag handler, so it applies to all output, including `--help`. Every setup runs, in
	 * `.extend()` order, so setups must not depend on each other; one cannot end the
	 * invocation except by throwing. Undo it with `ctx.defer(cleanup)`.
	 */
	readonly setup?: ((ctx: ExtensionSetupContext<F, Deps, MetaKeys>) => Awaitable<void>) | undefined;
	/**
	 * Selects the invocation's {@link Renderer}, once, after every setup and before any flag
	 * handler, so it sees what setups bound. Return (or resolve to) `undefined` to keep Core's
	 * default; Core awaits the selector, so it can lazy-load a formatter. A throw or rejection
	 * fails the invocation, rendered by default. Action and Context output written before then
	 * waits and goes through the selected renderer; without a selector in the application, it is
	 * written immediately. When a setup throws, Core still calls the selector (flags are bound)
	 * and renders the failure through the selected renderer; if the selector then fails too, the
	 * setup failure renders by default. When routing or argv syntax fails, before any setup, Core
	 * calls the selector after the `onError` hooks, as it does after setups otherwise, with the
	 * context they get, whose `input.flags` hold only what argv gave. A throwing selector or renderer there never replaces the
	 * failure, which then renders by default. So every flag is optional here, as in `onError`.
	 * At most one Extension in an application may set it.
	 */
	readonly renderer?:
		| ((
				ctx: ExtensionContext<NoKeys, Deps, MetaKeys> & {
					readonly flags: Readonly<Partial<InferExtensionFlags<F>>>;
				},
		  ) => Awaitable<Renderer | undefined>)
		| undefined;
	/**
	 * Runs in place of a missing Command Action, when no flag handler took the invocation,
	 * once the command's input is validated, and ends it as `handled`. At most one Extension
	 * on a root-to-command path may set it.
	 */
	readonly noAction?: ((ctx: ExtensionContext<F, Deps, MetaKeys>) => Awaitable<void>) | undefined;
	/**
	 * Supplies values from somewhere other than this run, such as a config file or the last run.
	 * Runs only when the Command Action will: after every setup, when no flag handler took the
	 * invocation, before every `preRun`. Hooks run from the nearest scope outward, in `.extend()`
	 * order within each scope. Call `bindDefaults(ctx, values)` to supply values. Core keeps only
	 * the names the command takes that have no value yet or only their default: the command line,
	 * an environment variable, typed `run()` input, a value bound in `setup`, and an earlier
	 * Extension's `defaults` all win. It converts the rest as `bindText()`
	 * does, so a bad value is the `PARSE` error the same word fails with on the command line, and
	 * a dropped value is never converted. Kept values report `bound` in `ctx.input.sources`.
	 */
	readonly defaults?: ((ctx: ExtensionContext<F, Deps, MetaKeys>) => Awaitable<void>) | undefined;
	/**
	 * Runs only when the Command Action will: after every `defaults`, when no flag handler took
	 * the invocation, before validation, in `.extend()` order. For checks and preparation that
	 * must precede every action but never `--help` or `--version`, such as a login check or
	 * a deprecation warning. Throw to fail the invocation; it cannot end it successfully.
	 * Return a function for work that must wait until every check passed, such as asking a
	 * question: once every `preRun` returned without throwing, Core calls the returned functions
	 * in `.extend()` order, still before validation. So a check never sees an answer.
	 */
	readonly preRun?:
		| ((ctx: ExtensionContext<F, Deps, MetaKeys>) => Awaitable<(() => Awaitable<void>) | void>)
		| undefined;
	/**
	 * Interpret the validated result of an action that ran, including a generator's final return.
	 * Treat the value as read-only. Hooks run from the nearest scope outward, in `.extend()`
	 * order within each scope, until one returns a decision.
	 * An explicit action exit code (including zero) overrides the decision's code. Its printer
	 * receives the routed writers only if neither a Renderer nor the command prints the result.
	 * A throwing hook or printer fails the invocation.
	 */
	readonly onResult?:
		| ((
				result: unknown,
				ctx: Omit<ExtensionContext<F, Deps, MetaKeys>, keyof InvocationIO>,
		  ) => Awaitable<ResultDecision | undefined>)
		| undefined;
	/**
	 * Runs after the invocation settles, in reverse `.extend()` order. This is the
	 * `finally` slot for cleanup and post-run side effects. A `completed` outcome
	 * carries the command's result as `result`: the awaited `.result()` schema output
	 * when declared, otherwise the Command Action's awaited return value. Hooks receive
	 * no event history; `run()` and `runCommand()` capture it for the caller.
	 */
	readonly postRun?:
		| ((ctx: ExtensionContext<F, Deps, MetaKeys>, outcome: InvocationOutcome) => Awaitable<void>)
		| undefined;
	/**
	 * Sees a failure in `execute()` only, and may return the function that prints it. Cancellation
	 * skips this hook, even when cleanup fails while unwinding it (see {@link Renderer.cleanup}).
	 * Core calls every Extension's `onError` in `.extend()` order, so each sees the error and may
	 * add to it. Then the selected {@link Renderer}'s `error` prints the failure;
	 * without one, the first function returned does, and that Extension is the outcome's `by`;
	 * without either, Core's default rendering. A hook that throws ends the chain: remaining hooks
	 * are skipped and no returned function prints. A returned function that throws leaves the
	 * failure to Core's default rendering.
	 *
	 * `ctx.defer(cleanup)`, called while the hooks run (not from the function returned), registers
	 * cleanup that runs once the failure has been rendered, also when rendering threw, last
	 * registered first; a cleanup that throws is reported as a cleanup failure and leaves the exit
	 * code unchanged.
	 *
	 * Every flag is optional here: routing or syntax-parse failures render with a fallback
	 * context whose `input.flags` hold only those the command line gave whose values convert; no
	 * environment value or default applies there.
	 */
	readonly onError?:
		| ((
				error: CaughtError,
				ctx: ExtensionContext<NoKeys, Deps, MetaKeys> & {
					readonly flags: Readonly<Partial<InferExtensionFlags<F>>>;
					readonly defer: ExtensionSetupContext["defer"];
				},
		  ) => Awaitable<(() => Awaitable<void>) | void>)
		| undefined;
}

/** The flag records an Extension contributes, keyed by attachment scope. */
export interface ExtensionFlagsDef {
	readonly local?: FlagsDef;
	readonly global?: FlagsDef;
}

type SchemaToken<F> = F extends { type: "boolean" }
	? boolean
	: F extends { type: "json" }
		? JsonValue
		: string;

type InferPreSchemaExtensionFlag<F extends FlagDef> = F extends {
	schema: unknown;
}
	? | (F extends { multiple: true } ? never : SchemaToken<F>)
		| ("multiple" extends keyof F
				? true extends F["multiple"]
					? Array<SchemaToken<F>>
					: never
				: never)
		| undefined
	: // Hooks run before validation enforces `required` and reports invalid values, which
		// stay unset (not defaulted), so a required or defaulted value may still be absent.
		true extends HasDefault<F>
		? InferFlags<{ value: F }>["value"] | (MayHoldInvalidValue<F> extends true ? undefined : never)
		: F extends { required: true }
			? InferFlags<{ value: F }>["value"] | undefined
			: InferFlags<{ value: F }>["value"];

// A `default` that may hold `undefined` or `null` is no default.
type HasDefault<F> = F extends { default: infer D }
	? [D] extends [NonNullable<D>]
		? true
		: false
	: false;

/** Value flags can fail coercion; a boolean only through its `env` variable. */
type MayHoldInvalidValue<F extends FlagDef> = F extends { type: "boolean" }
	? "env" extends keyof F
		? true
		: false
	: true;

/** Hook values before validation. Only global flags are in scope on every invocation. */
export type InferExtensionFlags<F extends ExtensionFlagsDef> = F extends unknown
	? Partial<HookValues<ScopedFlags<F, "local">>> & HookValues<ScopedFlags<F, "global">>
	: never;

// Dynamic or conditional records claim no typed ownership.
type HookValues<F extends FlagsDef> =
	IsClosedName<keyof F & string> extends true
		? IsUnion<F> extends true
			? Record<string, ParsedFlagValue>
			: {
					-readonly [K in keyof F]: NoKeys extends Pick<F, K>
						? ParsedFlagValue
						: InferPreSchemaExtensionFlag<F[K]>;
				}
		: Record<string, ParsedFlagValue>;

/** A documentation section an Extension contributes to one command path. */
export type ExtensionSectionContribution = CommandSectionInput & {
	readonly command: ReadonlyArray<string>;
};

// Accumulates in tail position so one Extension can `.add()` 45+ commands without TS2589.
type CommandDefinitionsDependencies<
	Commands extends ReadonlyArray<AnyCommandDefinition>,
	Acc = NoKeys,
> = Commands extends readonly [
	infer H extends AnyCommandDefinition,
	...infer T extends ReadonlyArray<AnyCommandDefinition>,
]
	? // A `never` element (e.g. a `{} as never` cast) would distribute DeclaredDepsOf
		// to `never` and poison the whole dependency intersection.
		CommandDefinitionsDependencies<T, Acc & ([H] extends [never] ? NoKeys : DeclaredDepsOf<H>)>
	: Commands extends readonly []
		? Acc
		: Acc & Record<string, ContextValue>;

type ExtensionDeps<
	Use extends ReadonlyArray<AnyContextFactory>,
	Provide extends ReadonlyArray<AnyContextInstance>,
	Commands extends ReadonlyArray<AnyCommandDefinition>,
> = ContextDemands<Use> & ContextsDependencies<Provide> & CommandDefinitionsDependencies<Commands>;

type AttachmentScope = "subtree" | "root";

declare const extensionHookProof: unique symbol;

/**
 * @internal Sealed runtime record behind an {@link Extension} handle. Runtime
 * consumers read it through `definingOf`, so structural copies of a handle keep
 * the declaration proofs `.extend()` checks.
 */
export interface ExtensionData<
	Deps extends ContextMap = ContextMap,
	Provide extends ReadonlyArray<AnyContextInstance> = ReadonlyArray<AnyContextInstance>,
	FlagDefs extends ExtensionFlagsDef = ExtensionFlagsDef,
	Commands extends ReadonlyArray<AnyCommandDefinition> = ReadonlyArray<AnyCommandDefinition>,
	out MetaKeys extends RootMetaKey = never,
	HookDeps extends ContextMap = Deps,
	HookFlags extends FlagsDef = NoKeys,
	Id extends string = string,
	Scope extends AttachmentScope = AttachmentScope,
	Owned extends string = string,
> {
	/** @internal Definition keys possibly owned, for entry-point checks only. */
	readonly _owned?: Owned;
	/** @internal Hook demands are distinct from command/provider attachment dependencies. */
	readonly _hookDeps?: HookDeps;
	/** @internal — phantom: flags of the Contexts hooks use, which every command parses */
	readonly _hookFlags?: HookFlags;
	readonly [extensionHookProof]?: (deps: HookDeps) => void;
	readonly id: Id;
	readonly scope: Scope;
	/** Definition keys this Extension owns; see {@link ExtensionBuilder.owns}. */
	readonly owns: OwnedKeysData;
	readonly flags: Readonly<FlagsDef>;
	readonly globalFlags: Readonly<FlagsDef>;
	/** @internal — phantom carrying the declared flag record for the flags' types */
	readonly _flagDefs?: FlagDefs;
	/** @internal — phantom: the root metadata keys its sections, build step, and hooks read */
	readonly _metaKeys?: MetaKeys;
	readonly commands: Commands;
	readonly use: ReadonlyArray<AnyContextFactory>;
	readonly provide: Provide;
	readonly sections?:
		| ((snapshot: RootCommandSnapshot<MetaKeys>) => ReadonlyArray<ExtensionSectionContribution>)
		| undefined;
	readonly build?:
		| ((ctx: ExtensionBuildContext<MetaKeys>) => Awaitable<BuildArtifacts>)
		| undefined;
	readonly hooks: ExtensionHooks<ExtensionFlagsDef, Deps, MetaKeys>;
	/** Flag handlers keyed by the owned flag they bind to. */
	readonly handlers: Readonly<Record<string, ExtensionHandler<ExtensionFlagsDef, Deps, MetaKeys>>>;
	readonly _deps?: Deps;
}

/**
 * An Extension handle accepted by `.extend()`. Contribution parameters default to
 * open sets; holders keep the private dependency and hook-demand proofs.
 */
export interface Extension<
	Deps extends ContextMap = ContextMap,
	Provide extends ReadonlyArray<AnyContextInstance> = ReadonlyArray<AnyContextInstance>,
	FlagDefs extends ExtensionFlagsDef = ExtensionFlagsDef,
	Commands extends ReadonlyArray<AnyCommandDefinition> = ReadonlyArray<AnyCommandDefinition>,
	out MetaKeys extends RootMetaKey = never,
	HookDeps extends ContextMap = Deps,
	HookFlags extends FlagsDef = NoKeys,
	Id extends string = string,
	Scope extends AttachmentScope = AttachmentScope,
	Owned extends string = string extends Id ? string : never,
> extends Defining<
	ExtensionData<Deps, Provide, FlagDefs, Commands, MetaKeys, HookDeps, HookFlags, Id, Scope, Owned>
> {
	readonly id: Id;
}

/**
 * @internal Broad Extension constraint. Not an instantiation of {@link Extension}: its hooks read
 * `Deps` and its record provides them, so no single `Deps` covers every Extension. It keeps the
 * root metadata keys, so `AnyExtension<Defined>` admits only Extensions whose sections, build
 * step, and hooks read keys in `Defined` (through `_metaKeys`, which also holds for generic keys).
 */
export interface AnyExtension<
	MetaKeys extends RootMetaKey = RootMetaKey,
	Scope extends AttachmentScope = AttachmentScope,
> extends Defining<AnyExtensionData<MetaKeys, Scope>> {
	readonly id: string;
}

/** What every Extension record holds, without the dependency types its hooks read. */
interface AnyExtensionData<MetaKeys extends RootMetaKey, Scope extends AttachmentScope> {
	readonly _owned?: string;
	readonly id: string;
	readonly scope: Scope;
	readonly owns: OwnedKeysData;
	readonly flags: Readonly<FlagsDef>;
	readonly globalFlags: Readonly<FlagsDef>;
	readonly commands: ReadonlyArray<AnyCommandDefinition>;
	readonly use: ReadonlyArray<AnyContextFactory>;
	readonly provide: ReadonlyArray<AnyContextInstance>;
	readonly _metaKeys?: MetaKeys;
}

/** @internal Broad Extension factory constraint: a required `never` argument admits a factory of any arguments and makes an erased one uncallable. */
export type AnyExtensionFactory = ((first: never, ...rest: Array<never>) => AnyExtension) & {
	readonly id: string;
};

/**
 * What a command's `.use()` accepts: a Context factory, or an Extension or Extension factory,
 * which stands for the Contexts that Extension provides.
 */
export type UseSource = AnyContextFactory | AnyExtension | AnyExtensionFactory;

type UseSourceDemands<S> = S extends AnyContextFactory
	? ContextDemands<[S]>
	: ExtensionProvidesOutput<S extends AnyExtensionFactory ? ReturnType<S> : S>;

// Tail-recursive so one `.use()` takes 46+ sources without TS2589.
type UseSourcesDemands<Us extends ReadonlyArray<unknown>, Acc = NoKeys> = Us extends readonly [
	infer H,
	...infer T,
]
	? UseSourcesDemands<T, Acc & UseSourceDemands<H>>
	: Acc;

/**
 * The Contexts a `.use()` call puts in `ctx` and demands: those it names, or an Extension's
 * provided ones. What their setups use is demanded where each is provided, not read (see
 * {@link ContextDemands}).
 */
export type UsedContexts<Us extends ReadonlyArray<UseSource>> =
	Us extends ReadonlyArray<AnyContextFactory>
		? ContextDemands<Us>
		: IsStaticTuple<Us> extends true
			? UseSourcesDemands<Us>
			: Record<string, ContextValue>;

type ExtensionProvidesOutput<E> =
	DefiningOf<E> extends {
		readonly provide: infer Provide extends ReadonlyArray<AnyContextInstance>;
	}
		? ContextsOutput<Provide>
		: NoKeys;
type ExtensionsRestProvidesOutput<Es extends ReadonlyArray<AnyExtension>> = Es extends readonly []
	? NoKeys
	: DefiningOf<Es[number]> extends {
				readonly provide: infer P extends ReadonlyArray<AnyContextInstance>;
		  }
		? P[number] extends never
			? NoKeys
			: Record<string, ContextValue>
		: NoKeys;

// Folds from the last leading Extension onto the rest's output, so the tail-recursive walk keeps
// last-write-wins nesting while one `.extend()` takes 45+ Extensions without TS2589.
type FoldExtensionsProvidesOutput<Es extends ReadonlyArray<unknown>, Acc> = Es extends readonly [
	...infer Init,
	infer Last,
]
	? FoldExtensionsProvidesOutput<Init, MergeProviders<ExtensionProvidesOutput<Last>, Acc>>
	: Acc;

type LeadingExtensionsProvidesOutput<
	Es extends ReadonlyArray<AnyExtension>,
	Leading extends ReadonlyArray<unknown>,
> = Es extends readonly [infer H, ...infer T extends ReadonlyArray<AnyExtension>]
	? LeadingExtensionsProvidesOutput<T, [...Leading, H]>
	: FoldExtensionsProvidesOutput<Leading, ExtensionsRestProvidesOutput<Es>>;

export type ExtensionsProvidesOutput<Es extends ReadonlyArray<AnyExtension>> =
	LeadingExtensionsProvidesOutput<Es, []>;

/**
 * A callable Extension constructor whose identity is also a section consumer.
 * Contribution parameters default to closed sets. Use `ContextMap`,
 * `readonly AnyContextInstance[]`, `ExtensionFlagsDef`, or
 * `readonly AnyCommandDefinition[]` to keep a namespace open.
 */
export type ExtensionFactory<
	Args extends ReadonlyArray<unknown> = [],
	Deps extends ContextMap = NoKeys,
	Provide extends ReadonlyArray<AnyContextInstance> = [],
	Flags extends ExtensionFlagsDef = NoKeys,
	Commands extends ReadonlyArray<AnyCommandDefinition> = [],
	MetaKeys extends RootMetaKey = never,
	HookDeps extends ContextMap = Deps,
	HookFlags extends FlagsDef = NoKeys,
	Id extends string = string,
	Scope extends AttachmentScope = AttachmentScope,
	Owned extends string = string extends Id ? string : never,
> = ExtensionFactoryOf<
	Args,
	Extension<Deps, Provide, Flags, Commands, MetaKeys, HookDeps, HookFlags, Id, Scope, Owned>,
	Id
>;

/** A root-only factory result with a literal id, commands, flags and required metadata, but no Contexts. */
export type NamedRootExtension<
	Id extends string,
	Commands extends ReadonlyArray<AnyCommandDefinition> = ReadonlyArray<AnyCommandDefinition>,
	Flags extends ExtensionFlagsDef = NoKeys,
	Meta extends RootMetaKey = never,
	Owned extends string = never,
> = ReturnType<
	ExtensionFactory<[], NoKeys, [], Flags, Commands, Meta, NoKeys, NoKeys, Id, "root", Owned>
>;

type ExtensionFactoryOf<Args extends ReadonlyArray<unknown>, E, Id extends string> = ((
	...args: Args
) => E) & { readonly id: Id };

// Name the sealed record through Extension so exported spread copies don't leak its private symbol.
type ExtensionHandle<E extends AnyExtension> =
	E extends Defining<
		ExtensionData<
			infer Deps,
			infer Provide,
			infer Flags,
			infer Commands,
			infer MetaKeys,
			infer HookDeps,
			infer HookFlags,
			infer SealedId,
			infer Scope,
			infer Owned
		>
	>
		? Omit<
				Extension<
					Deps,
					Provide,
					Flags,
					Commands,
					MetaKeys,
					HookDeps,
					HookFlags,
					SealedId,
					Scope,
					Owned
				>,
				"id"
			> & {
				readonly id: E["id"];
			}
		: E;

/** Hooks that run before flag validation, where pulling a Context that owns flags rejects. */
type PreValidationHook = "setup" | "renderer" | "defaults" | "preRun";

/**
 * The used Contexts a hook that runs before validation can read: those that own no flags,
 * themselves or through the Contexts their setup uses. A widened list stays as it is.
 */
type PreValidationContexts<
	Use extends ReadonlyArray<AnyContextFactory>,
	Acc extends ReadonlyArray<AnyContextFactory> = [],
> =
	IsStaticTuple<Use> extends true
		? Use extends readonly [
				infer H extends AnyContextFactory,
				...infer T extends ReadonlyArray<AnyContextFactory>,
			]
			? PreValidationContexts<T, keyof ContextUseFlags<[H]> extends never ? [...Acc, H] : Acc>
			: Acc
		: Use;

// Hooks read the owned flags and those of the Contexts they use.
type ExtensionHook<
	Name extends keyof ExtensionHooks,
	Use extends ReadonlyArray<AnyContextFactory>,
	F extends ExtensionFlagsDef,
	MetaKeys extends RootMetaKey,
	BeforeValidation extends boolean = Name extends PreValidationHook ? true : false,
> = NonNullable<
	ExtensionHooks<
		F & { global: ContextUseFlags<Use> },
		ContextDemands<BeforeValidation extends true ? PreValidationContexts<Use> : Use>,
		MetaKeys
	>[Name]
>;

/**
 * Immutable fluent Extension authoring handle returned by {@link defineExtension}.
 * Every method returns a new handle. Collection methods (`use`, `provide`,
 * `flags`, `globalFlags`, `add`) append; lifecycle setters (`setup`, `renderer`, `defaults`, `preRun`, `noAction`,
 * `onResult`, `postRun`, `onError`, `sections`, `build`, and `handle` per flag) replace the previous callback.
 * Callbacks are typed by the declarations made before them.
 */
export interface ExtensionBuilder<
	Use extends ReadonlyArray<AnyContextFactory> = [],
	Provide extends ReadonlyArray<AnyContextInstance> = [],
	OF extends ExtensionFlagsDef = NoKeys,
	Commands extends ReadonlyArray<AnyCommandDefinition> = [],
	MetaKeys extends RootMetaKey = never,
	Id extends string = string,
	Scope extends AttachmentScope = AttachmentScope,
	Owned extends string = never,
> extends Extension<
	ExtensionDeps<Use, Provide, Commands>,
	Provide,
	OF,
	Commands,
	MetaKeys,
	ContextDemands<Use>,
	ContextUseFlags<Use>,
	Id,
	Scope,
	Owned
> {
	/**
	 * Declare Contexts the hooks read from `ctx`. This consumes only: the
	 * application (or `.provide()`) must supply each Context. Commands in the
	 * subtree parse the flags these Contexts own.
	 */
	use<const Fs extends readonly [AnyContextFactory, ...Array<AnyContextFactory>]>(
		...factories: Fs
	): ExtensionBuilder<readonly [...Use, ...Fs], Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/**
	 * Supply default Contexts independent of registration order. Hooks and actions must
	 * declare reads with `.use()`. Only consumers parse the Contexts’ flags.
	 */
	provide<const Cs extends ReadonlyArray<AnyContextInstance>>(
		...instances: Cs & KnownContextInstances<Cs>
	): ExtensionBuilder<Use, readonly [...Provide, ...Cs], OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** Own flags only on the command that extends this Extension. They may require earlier global flags of this Extension. */
	flags<const F extends FlagsInput>(
		flags: F & FlagRecordErrors<F, ScopedFlags<OF, "global">>,
	): ExtensionBuilder<
		Use,
		Provide,
		OF & { local: DefinedFlags<F> },
		Commands,
		MetaKeys,
		Id,
		Scope,
		Owned
	>;
	/** Own flags on the attachment command and all its descendants. Repeated calls append. */
	globalFlags<const F extends FlagsInput>(
		flags: F & FlagRecordErrors<F>,
	): ExtensionBuilder<
		Use,
		Provide,
		OF & { global: DefinedFlags<F> },
		Commands,
		MetaKeys,
		Id,
		Scope,
		Owned
	>;
	/**
	 * Own definition keys that a package adds to argument, flag, or command definitions with
	 * module augmentation of `ArgExtras`, `FlagExtras`, `ValueFlagExtras`, or `CommandExtras`.
	 * Pass either key names (owned on every surface) or a per-surface `{ args?, flags?, commands? }`
	 * record with optional validators and `shared: true` opt-in. A definition that sets a key no
	 * installed Extension owns on that surface is a `DEFINITION` error (`unowned-key`), two
	 * Extensions claiming the same key on the same surface without `shared: true` is a `DEFINITION`
	 * error (`duplicate-owner`), and owning `toJSON`, `inputSchema`, `extension`, or `inherited`
	 * is a `DEFINITION` error (`reserved-name`). All checks run from source and in `crust build`.
	 */
	owns<
		const K extends Extract<
			keyof (ArgExtras & FlagExtras & ValueFlagExtras & CommandExtras),
			string
		> = never,
	>(
		...keys: ReadonlyArray<K>
	): ExtensionBuilder<
		Use,
		Provide,
		OF,
		Commands,
		MetaKeys,
		Id,
		Scope,
		Owned | `${keyof OwnedKeysConfig}:${K}`
	>;
	owns<const C extends OwnedKeysConfig>(
		// Keep contextual types for inline validators even without strictNullChecks.
		config: C & CheckClaims<C> & OwnedKeysConfig,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned | ConfigClaims<C>>;
	// A generic rule can defer CheckClaims. Infer the keys without inspecting
	// the rules rather than treating this Extension as an owner on every surface.
	owns<
		A extends Extract<keyof ArgExtras, string> = never,
		F extends Extract<keyof (FlagExtras & ValueFlagExtras), string> = never,
		M extends Extract<keyof CommandExtras, string> = never,
	>(
		config: OwnedKeysConfig & {
			readonly args?: Partial<Record<A, OwnedKeyRule<ArgDef> | undefined>> | undefined;
			readonly flags?: Partial<Record<F, OwnedKeyRule<FlagDef> | undefined>> | undefined;
			readonly commands?: Partial<Record<M, OwnedKeyRule<CommandMeta> | undefined>> | undefined;
		},
	): ExtensionBuilder<
		Use,
		Provide,
		OF,
		Commands,
		MetaKeys,
		Id,
		Scope,
		Owned | `flags:${F}` | `args:${A}` | `commands:${M}`
	>;
	/** Contribute children to the attachment command. Names and aliases must be unique among siblings. */
	add<const Ds extends ReadonlyArray<ChildCommandDefinition>>(
		...definitions: Ds
	): ExtensionBuilder<Use, Provide, OF, readonly [...Commands, ...Ds], MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.setup}. */
	setup(
		hook: ExtensionHook<"setup", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/**
	 * Take over the invocation when the user supplies `flag` (argv, environment, or typed
	 * `run()` input), unless it is a negated boolean: `run` replaces `preRun`, validation,
	 * and the Command Action, and the invocation ends as `handled`. Handlers run after every
	 * setup; eager handlers rank first, then the flag given first on the command line wins,
	 * whatever the `.extend()` order.
	 */
	handle(
		flag: keyof ScopedFlags<OF, "root"> & string,
		run: ExtensionHook<"noAction", Use, OF, MetaKeys, true>,
		options?: ExtensionHandleOptions,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** Select a Renderer from a root-only Extension. See {@link ExtensionHooks.renderer}. */
	renderer(
		this: [Scope] extends ["root"]
			? unknown
			: { readonly FIX_RENDERER_SCOPE: 'Pass { scope: "root" } to defineExtension()' },
		select: ExtensionHook<"renderer", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.defaults}. */
	defaults(
		hook: ExtensionHook<"defaults", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.preRun}. */
	preRun(
		hook: ExtensionHook<"preRun", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.noAction}. */
	noAction(
		hook: ExtensionHook<"noAction", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.onResult}. */
	onResult<H extends ExtensionHook<"onResult", Use, OF, MetaKeys>>(
		hook: H & UnknownKeysBrand<Awaited<ReturnType<H>>, ResultDecision>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.postRun}. */
	postRun(
		hook: ExtensionHook<"postRun", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** See {@link ExtensionHooks.onError}. */
	onError(
		hook: ExtensionHook<"onError", Use, OF, MetaKeys>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;

	/**
	 * Contribute documentation sections relative to the prepared attachment command. The callback
	 * runs on the first metadata read for the attachment or a prepared descendant. Source runs
	 * check root sections at preparation. Read the supplied authored snapshot: a saved invocation
	 * snapshot's `meta` could request the same sections recursively.
	 */
	sections(
		contribute: (
			snapshot: RootCommandSnapshot<MetaKeys>,
		) => ReadonlyArray<ExtensionSectionContribution>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/** Generate build artifacts; build tooling writes the returned files. */
	build(
		generate: (ctx: ExtensionBuildContext<MetaKeys>) => Awaitable<BuildArtifacts>,
	): ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>;
	/**
	 * Make a configurable Extension: each call passes this handle and the call
	 * arguments to `define`, which must return an Extension with this handle's id and scope.
	 */
	factory<Args extends ReadonlyArray<unknown>, E extends AnyExtension<RootMetaKey, Scope>>(
		this: AttachmentScope extends Scope
			? { readonly FIX_FACTORY_SCOPE: "Preserve the builder's inferred scope before .factory()" }
			: unknown,
		define: (
			extension: ExtensionBuilder<Use, Provide, OF, Commands, MetaKeys, Id, Scope, Owned>,
			...args: Args
		) => E,
	): ExtensionFactoryOf<Args, ExtensionHandle<E>, Id>;
}

interface ExtensionState extends Omit<ExtensionData, "flags" | "globalFlags"> {
	readonly flags: ReadonlyArray<readonly [name: string, def: FlagDef]>;
	readonly globalFlags: ExtensionState["flags"];
}

/** The runtime handle behind every {@link ExtensionBuilder}; its public signatures add the types. */
interface ErasedExtensionBuilder {
	readonly id: string;
	use(...factories: ReadonlyArray<AnyContextFactory>): ErasedExtensionBuilder;
	provide(...instances: ReadonlyArray<AnyContextInstance>): ErasedExtensionBuilder;
	flags(record: FlagsInput): ErasedExtensionBuilder;
	globalFlags(record: FlagsInput): ErasedExtensionBuilder;
	owns(...args: ReadonlyArray<string | OwnedKeysConfig>): ErasedExtensionBuilder;
	add(...definitions: ReadonlyArray<AnyCommandDefinition>): ErasedExtensionBuilder;
	setup(setup: ExtensionHooks["setup"]): ErasedExtensionBuilder;
	renderer(renderer: ExtensionHooks["renderer"]): ErasedExtensionBuilder;
	defaults(defaults: ExtensionHooks["defaults"]): ErasedExtensionBuilder;
	preRun(preRun: ExtensionHooks["preRun"]): ErasedExtensionBuilder;
	handle(
		flag: string,
		run: ExtensionHandler["run"],
		options?: ExtensionHandleOptions,
	): ErasedExtensionBuilder;
	noAction(noAction: ExtensionHooks["noAction"]): ErasedExtensionBuilder;
	onResult(onResult: ExtensionHooks["onResult"]): ErasedExtensionBuilder;
	postRun(postRun: ExtensionHooks["postRun"]): ErasedExtensionBuilder;
	onError(onError: ExtensionHooks["onError"]): ErasedExtensionBuilder;
	sections(sections: ExtensionData["sections"]): ErasedExtensionBuilder;
	build(build: ExtensionData["build"]): ErasedExtensionBuilder;
	factory(
		define: (extension: ErasedExtensionBuilder, ...args: Array<unknown>) => AnyExtension,
	): AnyExtensionFactory;
}

// Fields a snapshot sets itself, which would replace an owned key of that name, and `toJSON`,
// which JSON.stringify would call in place of writing the definition.
const SNAPSHOT_KEYS = /* @__PURE__ */ new Set(["inputSchema", "extension", "inherited", "toJSON"]);

const EMPTY_OWNS: OwnedKeysData = /* @__PURE__ */ Object.freeze({
	args: /* @__PURE__ */ Object.freeze([]),
	flags: /* @__PURE__ */ Object.freeze([]),
	commands: /* @__PURE__ */ Object.freeze([]),
});

function assertOwnedKeyName(extensionId: string, key: string): void {
	if (SNAPSHOT_KEYS.has(key)) {
		throw new CrustError(
			"DEFINITION",
			`Extension "${extensionId}" cannot own "${key}": a snapshot uses that name itself`,
			{ subject: "extension", name: extensionId, reason: "reserved-name" },
		);
	}
}

function parseOwnedSurface<Def>(
	extensionId: string,
	spec: Readonly<Record<string, OwnedKeyRule<Def> | undefined>> | undefined,
): Array<OwnedKeyRegistration<Def>> {
	if (spec === undefined) {
		return [];
	}
	const entries: Array<OwnedKeyRegistration<Def>> = [];
	for (const [key, rule] of Object.entries(spec)) {
		if (rule === undefined) {
			continue;
		}
		assertOwnedKeyName(extensionId, key);
		if (rule === true) {
			entries.push({ key, shared: false });
		} else if (typeof rule === "function") {
			entries.push({ key, validate: rule, shared: false });
		} else {
			entries.push({ key, validate: rule.validate, shared: rule.shared === true });
		}
	}
	return entries;
}

function createExtension(state: ExtensionState): ErasedExtensionBuilder {
	const globalFlags = Object.freeze(toFlagsRecord(state.globalFlags));
	const flags = Object.freeze(toFlagsRecord(state.flags, globalFlags));

	const fields: Writable<ExtensionData> = {
		id: state.id,
		scope: state.scope,
		owns:
			typeof __CRUST_BUILT__ !== "undefined"
				? EMPTY_OWNS
				: Object.freeze({
						args: Object.freeze([...state.owns.args]),
						flags: Object.freeze([...state.owns.flags]),
						commands: Object.freeze([...state.owns.commands]),
					}),
		flags,
		globalFlags,
		commands: Object.freeze([...state.commands]),
		use: Object.freeze([...state.use]),
		provide: Object.freeze([...state.provide]),
		hooks: Object.freeze({ ...state.hooks }),
		handlers: Object.freeze({ ...state.handlers }),
	};
	if (state.sections) {
		fields.sections = state.sections;
	}
	if (state.build) {
		fields.build = state.build;
	}
	const data: ExtensionData = Object.freeze(fields);
	extensionRuntimes.set(data, applyExtensions);
	const next = (change: Partial<ExtensionState>) => createExtension({ ...state, ...change });
	const append = (entries: ExtensionState["flags"], record: FlagsInput) => [
		...entries,
		...flagRecordEntries(record).map(([name, def]) => [name, ownDefinition(def)] as const),
	];
	const handle = {
		id: state.id,
		use: (...factories: ReadonlyArray<AnyContextFactory>) =>
			next({ use: [...state.use, ...factories.map(definingOf)] }),
		provide: (...instances: ReadonlyArray<AnyContextInstance>) =>
			next({ provide: [...state.provide, ...instances.map(definingOf)] }),
		flags: (record: FlagsInput) => next({ flags: append(state.flags, record) }),
		globalFlags: (record: FlagsInput) => next({ globalFlags: append(state.globalFlags, record) }),
		owns: (...args: ReadonlyArray<string | OwnedKeysConfig>) => {
			// Inside the `if`, not after an early return: only then does a built CLI drop this code.
			if (typeof __CRUST_BUILT__ === "undefined") {
				const [first] = args;
				if (typeof first === "object" && first !== null) {
					return next({
						owns: {
							args: [...state.owns.args, ...parseOwnedSurface(state.id, first.args)],
							flags: [...state.owns.flags, ...parseOwnedSurface(state.id, first.flags)],
							commands: [...state.owns.commands, ...parseOwnedSurface(state.id, first.commands)],
						},
					});
				}
				const keys = args.filter((key): key is string => typeof key === "string");
				for (const key of keys) {
					assertOwnedKeyName(state.id, key);
				}
				const added = keys.map((key) => ({ key, shared: false }));
				return next({
					owns: {
						args: [...state.owns.args, ...added],
						flags: [...state.owns.flags, ...added],
						commands: [...state.owns.commands, ...added],
					},
				});
			}
			return sealed;
		},
		add: (...definitions: ReadonlyArray<AnyCommandDefinition>) =>
			next({ commands: [...state.commands, ...definitions] }),
		setup: (setup: ExtensionHooks["setup"]) => next({ hooks: { ...state.hooks, setup } }),
		renderer: (renderer: ExtensionHooks["renderer"]) => {
			if (typeof __CRUST_BUILT__ === "undefined" && state.scope !== "root") {
				throw new CrustError(
					"DEFINITION",
					`Extension "${state.id}" cannot set .renderer(); pass { scope: "root" } to defineExtension()`,
					{ subject: "extension", name: state.id, reason: "renderer-scope" },
				);
			}
			return next({ hooks: { ...state.hooks, renderer } });
		},
		defaults: (defaults: ExtensionHooks["defaults"]) =>
			next({ hooks: { ...state.hooks, defaults } }),
		preRun: (preRun: ExtensionHooks["preRun"]) => next({ hooks: { ...state.hooks, preRun } }),
		handle: (flag: string, run: ExtensionHandler["run"], options: ExtensionHandleOptions = {}) => {
			// A dynamic flag record hides its names from the types.
			if (typeof __CRUST_BUILT__ === "undefined" && !Object.hasOwn(flags, flag)) {
				throw new CrustError(
					"DEFINITION",
					`Extension "${state.id}" handles flag "--${flag}", which it does not own`,
					{ subject: "extension", name: state.id, reason: "unknown-handle-flag" },
				);
			}
			return next({
				handlers: { ...state.handlers, [flag]: { eager: options.eager ?? false, run } },
			});
		},
		noAction: (noAction: ExtensionHooks["noAction"]) =>
			next({ hooks: { ...state.hooks, noAction } }),
		onResult: (onResult: ExtensionHooks["onResult"]) =>
			next({ hooks: { ...state.hooks, onResult } }),
		postRun: (postRun: ExtensionHooks["postRun"]) => next({ hooks: { ...state.hooks, postRun } }),
		onError: (onError: ExtensionHooks["onError"]) => next({ hooks: { ...state.hooks, onError } }),
		sections: (sections: ExtensionData["sections"]) => next({ sections }),
		build: (build: ExtensionData["build"]) => next({ build }),
		factory: (
			define: (extension: ErasedExtensionBuilder, ...args: Array<unknown>) => AnyExtension,
		) =>
			Object.assign(
				(...args: Array<unknown>) => {
					const extension = define(sealed, ...args);
					if (typeof __CRUST_BUILT__ === "undefined") {
						const { id, scope } = definingOf(extension);
						if (id !== state.id) {
							throw new CrustError(
								"DEFINITION",
								`Extension factory "${state.id}" returned Extension "${id}"; return an Extension built from the handle it receives`,
								{ subject: "extension", name: state.id, reason: "factory-id-mismatch" },
							);
						}
						if (scope !== state.scope) {
							throw new CrustError(
								"DEFINITION",
								`Extension factory "${state.id}" changed scope; return an Extension built from the handle it receives`,
								{ subject: "extension", name: state.id, reason: "factory-scope-mismatch" },
							);
						}
					}
					return extension;
				},
				{ id: state.id },
			),
	};
	const sealed: ErasedExtensionBuilder = sealHandle(handle, data);
	return sealed;
}

/**
 * Start an immutable fluent Extension definition.
 *
 * Extensions apply to the command that extends them and its descendants. Set
 * `scope: "root"` for entry-only behavior, including `.renderer()` and required root metadata.
 * Scope is fixed at declaration. Narrow a dynamic scope before calling `defineExtension()`.
 * Use a non-empty, trimmed id (`acme:preview`), once per root-to-command path.
 * `defineExtension<"version", typeof id>(id, { scope: "root" })` requires a version
 * and retains a literal id for duplicate and missing Extension checks. Chain
 * `.factory()` for a configurable Extension whose identity is a section consumer.
 */
export function defineExtension<
	MetaKeys extends RootMetaKey = never,
	const Id extends string = string,
>(
	id: Id,
	options: { readonly scope: "root" },
): ExtensionBuilder<[], [], NoKeys, [], MetaKeys, Id, "root">;
/** Define an Extension for the attached command and its descendants. Use a unique id on each command path. */
export function defineExtension<
	MetaKeys extends RootMetaKey = never,
	const Id extends string = string,
>(
	id: Id,
	...config: [MetaKeys] extends [never] ? [options?: { readonly scope?: "subtree" }] : never
): ExtensionBuilder<[], [], NoKeys, [], MetaKeys, Id, "subtree">;
export function defineExtension(
	id: string,
	options?: { readonly scope?: AttachmentScope },
): object {
	// Untrimmed ids like " x " would be distinct from "x" yet render identically
	// in error messages and audience mismatches, so reject them at the boundary.
	if (typeof __CRUST_BUILT__ === "undefined" && (!id || id !== id.trim())) {
		throw new CrustError("DEFINITION", "Extension id must be a non-empty, trimmed string", {
			subject: "extension",
			reason: "empty-id",
		});
	}
	return createExtension({
		id,
		scope: options?.scope ?? "subtree",
		owns: EMPTY_OWNS,
		use: [],
		provide: [],
		flags: [],
		globalFlags: [],
		commands: [],
		hooks: {},
		handlers: {},
	});
}
