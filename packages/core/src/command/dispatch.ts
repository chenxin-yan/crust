import { contextRuntimeIn, definingOf } from "../api/context-keys.ts";
import type { AnyContextInstance } from "../api/context.ts";
import type {
	BindTextInput,
	ExtensionDefaults,
	ExtensionSetupContext,
	ExtensionContext,
	InvocationOutcome,
	ParsedCommandArgv,
} from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import {
	bindStructuredInput,
	convertStructuredInput,
	mergeConvertedInput,
	parseArgs,
	parseStructured,
	validateParsed,
} from "../parsing/parser.ts";
import type { ArgvParseResult } from "../parsing/parser.ts";
import { applyOutputSchema, applySchemas, validateBoundSchemas } from "../parsing/schema.ts";
import { flagEntries, flagsMayDeclare } from "../parsing/spellings.ts";
import type { Awaitable, ExecuteOptions, OutputStream, RunInputPayload } from "../types.ts";
import { createContextResolver } from "./context-resolver.ts";
import type { ContextResolver } from "./context-resolver.ts";
import type { AnyCommandDefinition, CrustCommandContext } from "./crust.ts";
import type { BoundHandler, PreparedInvocation } from "./invocation.ts";
import type { InvocationOutput } from "./io.ts";
import { commandPathOf, hasChildren } from "./node.ts";
import type { CommandNode } from "./node.ts";
import { commandNotFound, missingCommand, resolveCommand, snapshotPaths } from "./router.ts";
import type { CommandRoute } from "./router.ts";
import { createSnapshotProjector } from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";

/** An invocation starts from terminal argv or a typed path plus structured values. */
export type InvocationInput =
	// An array no caller changes later: `execute()` passes its own copy.
	| { readonly argv: ReadonlyArray<string> }
	| { readonly path: ReadonlyArray<string>; readonly input: RunInputPayload };

interface ResolvedInput {
	argv: ReadonlyArray<string>;
	route: CommandRoute;
	parsed: ArgvParseResult;
}

/**
 * The errors routing or reading argv threw: the fallback `onError` context recovers flags for
 * these alone, since a later failure before dispatch has a context can carry the same code.
 */
export const argvFailures: WeakSet<object> = /* @__PURE__ */ new WeakSet();

/** Per Extension context, where its `defer` puts cleanups while `onError` hooks run. */
export const failureCleanups: WeakMap<
	object,
	Array<() => void | PromiseLike<void>>
> = /* @__PURE__ */ new WeakMap();

/** `defer` outside setups: accepted only while `onError` hooks run for `context`. */
export function deferFailureCleanup(
	context: ExtensionContext,
	cleanup: () => void | PromiseLike<void>,
): void {
	const cleanups = failureCleanups.get(context);
	if (!cleanups) {
		throw new CrustError(
			"DEFINITION",
			"Extension cleanup can only be registered while Extension setups or onError hooks run.",
			{ subject: "extension", reason: "extension-defer-after-setup" },
		);
	}
	cleanups.push(cleanup);
}

function resolveArgvInput(root: CommandNode, argv: ReadonlyArray<string>): ResolvedInput {
	try {
		const route = resolveCommand(root, argv, true);
		return { argv, route, parsed: parseArgs(route.command, route.argv) };
	} catch (error) {
		if (error instanceof CrustError) {
			argvFailures.add(error);
		}
		throw error;
	}
}

/** Resolve a typed path, rejecting any element the router cannot consume as a command. */
export function resolveTypedPath(root: CommandNode, path: ReadonlyArray<string>): CommandRoute {
	const route = resolveCommand(root, path);
	// An unconsumed path element, a hole included, would otherwise silently run the nearest
	// resolved ancestor: the first one is the command not found.
	for (const unconsumed of route.argv) {
		throw commandNotFound(route.command, unconsumed, route.commandPath);
	}
	return route;
}

/** `argv` as the command at `path` (root name first) would receive it, without running anything. */
export async function parseCommandArgv(
	root: CommandNode,
	path: ReadonlyArray<string>,
	argv: ReadonlyArray<string>,
	snapshotAt: SnapshotAt,
): Promise<ParsedCommandArgv> {
	if (path[0] !== root.meta.name) {
		throw new CrustError(
			"PARSE",
			`A command path starts with the root command "${root.meta.name}".`,
		);
	}
	const { command, commandPath } = resolveTypedPath(root, path.slice(1));
	const parsed = parseArgs(command, [...argv]);
	validateParsed(command, parsed);
	const { args, flags } = await applySchemas(command, parsed);
	return {
		path: Object.freeze([...commandPath]),
		args,
		flags,
		get command() {
			return snapshotAt(command, commandPath);
		},
	};
}

function resolveStructuredInput(
	root: CommandNode,
	path: ReadonlyArray<string>,
	input: RunInputPayload,
): ResolvedInput {
	const route = resolveTypedPath(root, path);
	// Copied: hooks read it after awaits, when `run()`'s caller may have changed its array.
	return { argv: [...path], route, parsed: parseStructured(route.command, input, process.env) };
}

/** One invocation's snapshots, each projected when first read. */
interface LazySnapshots {
	readonly rootCommand: () => ExtensionContext["rootCommand"];
	readonly command: () => ExtensionContext["command"];
	readonly at: SnapshotAt;
}

/**
 * Lazy `rootCommand` / `command` projections. Most invocations read only the routed
 * command (help checks `hasAction`) or root metadata (version, update checks), so
 * `rootCommand` projects its children, and runs their pending recipes, only when they
 * are read. Both share one cache, so the routed snapshot is the same object inside
 * the root projection.
 */
export function lazySnapshots(
	prepared: PreparedInvocation,
	command: CommandNode,
	commandPath: ReadonlyArray<string>,
): LazySnapshots {
	let project: ReturnType<typeof createSnapshotProjector> | undefined;
	const getProject = () => (project ??= createSnapshotProjector(prepared.rootNode));
	const at: SnapshotAt = (node, path) => {
		const snapshot = getProject()(node);
		// `unknownCommand(command, name)` reads it.
		snapshotPaths.set(snapshot, path);
		return snapshot;
	};
	return {
		rootCommand: () => getProject()(prepared.rootNode),
		command: () => at(command, commandPath),
		at,
	};
}

/** The snapshot of a prepared command at its canonical path, from one invocation's projection. */
type SnapshotAt = (node: CommandNode, commandPath: ReadonlyArray<string>) => CommandSnapshot;

/**
 * The flag handler that takes the invocation: eager handlers first, then the flag given
 * first. A negated boolean (`--no-preview`, or only negations of a repeatable one) or a
 * value that failed conversion selects nothing.
 */
function selectHandler(
	handlers: ReadonlyMap<string, BoundHandler> | undefined,
	parsed: ArgvParseResult,
	isRoot: boolean,
): BoundHandler | undefined {
	let first: BoundHandler | undefined;
	for (const flag of parsed.flagOrder) {
		const handler = handlers?.get(flag);
		const value = parsed.flags[flag];
		if (!handler || (handler.rootOnly && !isRoot) || value === undefined) {
			continue;
		}
		if (
			handler.boolean &&
			(value === false || (Array.isArray(value) && value.every((item) => item === false)))
		) {
			continue;
		}
		if (handler.eager) {
			return handler;
		}
		first ??= handler;
	}
	return first;
}

/** One invocation's action events: the caller's live callback, and every event once a generator action starts. */
export interface ActionEventStream {
	readonly onEvent?: ExecuteOptions["onEvent"];
	events?: Array<unknown>;
}

/** One stderr warning for each deprecated command on the route and each deprecated flag argv gave. */
function warnDeprecated(route: CommandRoute, parsed: ArgvParseResult, stderr: OutputStream): void {
	for (const [index, node] of route.commands.entries()) {
		const { deprecated } = node.meta;
		if (deprecated !== undefined) {
			stderr(
				`Warning: command "${route.commandPath.slice(0, index + 1).join(" ")}" is deprecated. ${deprecated}`,
			);
		}
	}
	if (!flagsMayDeclare(route.command.effectiveFlags, "deprecated")) {
		return;
	}
	for (const [name, def] of flagEntries(route.command.effectiveFlags)) {
		if (parsed.sources.flags[name] !== "argv") {
			continue;
		}
		const value = parsed.flags[name];
		// A group's member is the flag given.
		const member =
			def.flags && typeof value === "object" && value !== null && "flag" in value
				? String(value.flag)
				: undefined;
		const deprecated = member === undefined ? def.deprecated : def.flags?.[member]?.deprecated;
		if (deprecated !== undefined) {
			stderr(`Warning: flag "--${member ?? name}" is deprecated. ${deprecated}`);
		}
	}
}

/**
 * Resolve, parse, and run one invocation without rendering failures: {@link dispatchIn} inside
 * `await using disposal = new AsyncDisposableStack()`, written out by hand.
 *
 * TODO: declare the stack here with `await using` again once `bun build --target node` can keep
 * it (https://github.com/oven-sh/bun/issues/49938). It lowers `using` to a helper runtime, 300
 * to 400 B gzip in every Node package, although Node 24 runs the declaration natively.
 */
export async function dispatch(
	...args: Parameters<typeof dispatchIn> extends [unknown, ...infer Rest] ? Rest : never
): ReturnType<typeof dispatchIn> {
	const disposal = new AsyncDisposableStack();
	// Read now, as `await using` reads the disposer when the resource is declared.
	const dispose = disposal[Symbol.asyncDispose].bind(disposal);
	let result: Awaited<ReturnType<typeof dispatchIn>>;
	try {
		result = await dispatchIn(disposal, ...args);
	} catch (error) {
		try {
			await dispose();
		} catch (disposeError) {
			throw new SuppressedError(disposeError, error, "An error was suppressed during disposal");
		}
		throw error;
	}
	await dispose();
	return result;
}

async function dispatchIn(
	// One resource scope and resolver span pre-run, the action, and post-run.
	disposal: AsyncDisposableStack,
	input: InvocationInput,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
	stream: ActionEventStream,
	// The caller's `provide` option: replaces the same-name Contexts for this invocation.
	provide: ReadonlyArray<AnyContextInstance> | undefined,
	onExtensionContext?: (context: () => ExtensionSetupContext) => void,
	onFailure?: (
		error: CaughtError,
		// `undefined` when the application extends nothing.
		context: (() => ExtensionSetupContext) | undefined,
	) => Promise<string | undefined>,
): Promise<
	| { status: "completed"; result: unknown; exitCode: number; events?: ReadonlyArray<unknown> }
	| { status: "handled"; by: string; exitCode: 0 }
> {
	const { rootNode } = prepared;

	// Routing and syntax parsing — failures flow directly to the caller. Value errors
	// wait in `parsed.valueErrors` for `terminal()`, so a `--help` handler still wins.
	const { argv, route, parsed } =
		"argv" in input
			? resolveArgvInput(rootNode, input.argv)
			: resolveStructuredInput(rootNode, input.path, input.input);
	const resolvedNode = route.command;
	if ("argv" in input) {
		warnDeprecated(route, parsed, output.io.stderr);
	}
	// Set by the action's `exitCode(n)`; the last call wins.
	let actionExitCode = 0;

	// The resolver takes the last instance of a name, so a replacement wins.
	const contexts = resolvedNode.contexts.map(({ instance }) => instance);
	const replacements = (provide ?? []).map(definingOf);
	contextRuntimeIn(replacements)?.mergeProvideReplacements(contexts, replacements);
	const resolver = createContextResolver(
		contexts,
		resolvedNode.flagContexts,
		output.routed,
		disposal,
		signal,
	);

	const snapshots = lazySnapshots(prepared, resolvedNode, route.commandPath);

	const validate = async () => {
		// What Extension hooks bound, read live.
		const bound = hooks ? hooks.bound() : parsed;
		validateParsed(resolvedNode, bound, hooks?.hints);

		// Standard Schemas on arg/flag definitions own value validation and
		// transformation; actions and flag-owning Contexts receive schema outputs.
		const validated = await applySchemas(resolvedNode, bound);
		resolver.setValidatedFlags(validated.flags);
		return validated;
	};

	const terminal = async () => {
		const validated = await validate();

		let result: unknown;
		if (resolvedNode.run) {
			const context = {
				args: validated.args,
				flags: validated.flags,
				ctx: resolver.bag(contexts),
				signal,
				get command() {
					return snapshots.command();
				},
				get rootCommand() {
					return snapshots.rootCommand();
				},
				stdin: output.routed.stdin,
				stdout: output.routed.stdout,
				stderr: output.routed.stderr,
				exitCode: (code: number) => {
					if (!Number.isSafeInteger(code)) {
						throw new RangeError(`exitCode(${code}): not an integer.`);
					}
					actionExitCode = code;
				},
				// A fresh invocation, cancelled with this one unless given its own signal.
				runCommand: (path, payload, options) =>
					prepared.runCommand(path, payload, { ...options, signal: options?.signal ?? signal }),
			} satisfies CrustCommandContext;
			// Streams exactly when the action's type says so: it returns an async generator itself,
			// not a promise of one, so `async () => watch()` returns the generator as its result.
			const returned = resolvedNode.run(context);
			result = isAsyncGenerator(returned)
				? await drain(returned, (stream.events = []))
				: await returned;
		}
		// An actionless command's `undefined` result still meets its `.output()` contract.
		const checked = resolvedNode.outputSchema
			? await applyOutputSchema(resolvedNode.outputSchema, result)
			: result;
		// A renderer only sees results of an action that ran.
		if (resolvedNode.run) {
			output.renderer?.result?.(checked);
		}
		return checked;
	};

	/** Deliver each yielded event live and return the generator's `return` value. */
	// oxlint-disable-next-line quality/no-unknown-returns -- `drain` returns the erased generator's completion value, not one of its yielded events; dispatch may further validate or replace that value.
	const drain = async (generator: AsyncGenerator, events: Array<unknown>): Promise<unknown> => {
		let done = false;
		try {
			output.renderer?.stream?.();
			for (;;) {
				signal.throwIfAborted();
				const step = await generator.next();
				done = step.done === true;
				// Also after the step: an abort during the final step must not complete the invocation.
				signal.throwIfAborted();
				if (step.done) {
					return step.value;
				}
				events.push(step.value);
				output.renderer?.event?.(step.value);
				await stream.onEvent?.(step.value);
			}
		} catch (error) {
			if (done) {
				throw error;
			}
			// Runs the generator's own `finally` on abort or a throwing consumer; a no-op once it threw.
			// A `finally` that yields suspends `return()`, so resume it to the end; values it
			// yields while closing are not events.
			try {
				for (let step = await generator.return(undefined); !step.done;) {
					step = await generator.next();
				}
			} catch (closeError) {
				// Same shape as a failed disposal: the cleanup failure wraps the original as `suppressed`.
				throw new SuppressedError(closeError, error, "Closing the action's generator failed.");
			}
			throw error;
		}
	};

	const hooks = prepared.hooks?.(
		prepared,
		argv,
		route,
		parsed,
		output,
		signal,
		disposal,
		resolver,
		snapshots,
	);
	if (hooks) {
		onExtensionContext?.(hooks.context);
	}

	let outcome: InvocationOutcome;
	try {
		try {
			let handled: HandledByHook | undefined;
			if (hooks) {
				// Each hook's result is awaited here, in this invocation's frame, as when the hooks ran
				// in it: a hook's failure reaches `onError` before anything the hook queued runs.
				const steps = hooks.before();
				let step = steps.next();
				while (!step.done) {
					let value: unknown;
					try {
						value = await step.value;
					} catch (error) {
						step = steps.throw(error);
						continue;
					}
					step = steps.next(value);
				}
				handled = step.value;
			}
			const isGroup = hasChildren(resolvedNode.subCommands);
			if (handled) {
				outcome = handled;
			} else if (!resolvedNode.run && (prepared.noAction || isGroup)) {
				// A command without an action checks its input as one with an action does. A group typed
				// bare shows help or names its commands, as cobra does, even when a required value is
				// missing; typed `run()` input is code, whose required values TypeScript enforces.
				const bareGroup = isGroup && "argv" in input && route.argv.length === 0;
				if (!bareGroup) {
					await validate();
				}
				// `noAction` comes with the hooks: an Extension set it.
				if (!prepared.noAction || !hooks) {
					throw missingCommand(resolvedNode);
				}
				await prepared.noAction.run(hooks.context());
				outcome = { status: "handled", by: prepared.noAction.by };
			} else {
				const result = await terminal();
				outcome = { status: "completed", result, ...eventsOf(stream) };
			}
		} catch (error) {
			// A failing selector leaves no renderer: the failure and the output waiting for it render by default.
			if (!output.renderer) {
				output.choose(undefined);
			}
			const by = await onFailure?.(error, hooks?.context);
			outcome =
				by === undefined
					? { status: "failed", error, ...eventsOf(stream) }
					: { status: "failed", error, by, ...eventsOf(stream) };
		}

		// Frozen so a mutating post-run hook cannot rewrite the outcome Core
		// trusts below (e.g. flipping "failed" to "completed" to mask an error).
		Object.freeze(outcome);

		// Here, not with the other hooks: a fire-and-forget pull a `postRun` hook leaves behind
		// meets the resolver's cleanup below, with no wait in between.
		let postRunFailure: { error: CaughtError } | undefined;
		if (hooks) {
			const postRun = prepared.postRunExtensions ?? prepared.extensions;
			for (let index = postRun.length - 1; index >= 0; index--) {
				const extension = postRun[index];
				try {
					if (extension?.hooks?.postRun) {
						await extension.hooks.postRun(hooks.context(), outcome);
					}
				} catch (error) {
					if (outcome.status !== "failed") {
						postRunFailure ??= { error };
					}
				}
			}
		}

		if (outcome.status === "failed") {
			throw outcome.error;
		}
		if (postRunFailure) {
			throw postRunFailure.error;
		}
	} finally {
		// A rejected sibling pull can leave another setup in flight; wait for it
		// so its value registers its disposer before the disposal scope exits.
		await resolver.settle();
	}
	return outcome.status === "handled"
		? { status: "handled", by: outcome.by, exitCode: 0 }
		: {
				status: "completed",
				result: outcome.result,
				exitCode: actionExitCode,
				...eventsOf(stream),
			};
}

/** One invocation's Extension hooks around its action: what `dispatchIn` runs for an application with Extensions. */
export interface InvocationHooks {
	/** The context every hook receives, built on first use. */
	readonly context: () => ExtensionSetupContext;
	/** The input as parsed, and as `bindInput`, `bindText` and `defaults` hooks have added to it since. */
	bound(): ArgvParseResult;
	/** What `defaults` hooks said about where a value they could not supply may be set. */
	readonly hints: Array<NonNullable<ExtensionDefaults["hints"]>>;
	/**
	 * Setups and the Renderer's selector, then the flag handler that takes the invocation, else
	 * `defaults` and `preRun` before an action: the handler's outcome, if one took it. Yields what
	 * each hook returns; the caller awaits it and sends back the value, or throws in the failure.
	 */
	before(): Generator<unknown, HandledByHook | undefined, unknown>;
}

/** The outcome of an invocation a flag handler took. */
interface HandledByHook {
	readonly status: "handled";
	readonly by: string;
}

/**
 * In a hook generator, `yield* awaited(value)` gives what `await value` would: `dispatchIn`
 * awaits the yielded value in its own frame and sends the result back.
 */
function* awaited<T>(value: T): Generator<T, Awaited<T>, Awaited<T>> {
	return yield value;
}

/** The Extension hooks of one invocation `dispatchIn` resolved and parsed. */
export function extensionHooks(
	prepared: PreparedInvocation,
	argv: ReadonlyArray<string>,
	route: CommandRoute,
	parsed: ArgvParseResult,
	output: InvocationOutput,
	signal: AbortSignal,
	disposal: AsyncDisposableStack,
	resolver: ContextResolver,
	snapshots: LazySnapshots,
): InvocationHooks {
	const { rootNode, extensions } = prepared;
	// `bindInput` and `bindText` add to this; hooks and `terminal()` read it live.
	let bound = parsed;
	const hints: InvocationHooks["hints"] = [];
	const resolvedNode = route.command;
	// Setups register cleanup only while they run; one shared object keeps per-invocation
	// identity (e.g. WeakMap keys) from setup through onError.
	let settingUp = false;
	function bindText(payload: BindTextInput): void;
	function bindText(payload: BindTextInput, options: { readonly validate: true }): Promise<void>;
	function bindText(
		payload: BindTextInput,
		options?: { readonly validate?: true | undefined },
	): void | Promise<void> {
		if (options?.validate) {
			return (async () => {
				// Converted once, before the schemas run: what they check is what gets bound.
				const converted = convertStructuredInput(resolvedNode, bound, payload, true);
				await validateBoundSchemas(resolvedNode, mergeConvertedInput(bound, converted), payload);
				// Merged over the current state: a binding made while the schemas ran stays.
				bound = mergeConvertedInput(bound, converted);
			})();
		}
		bound = bindStructuredInput(resolvedNode, bound, payload, true);
	}
	// Built on first use: an invocation no hook, handler, or renderer reads never pays for it.
	let builtExtensionContext: ExtensionSetupContext | undefined;
	const extensionContext = (): ExtensionSetupContext =>
		(builtExtensionContext ??= Object.freeze({
			argv,
			get rootCommand() {
				return snapshots.rootCommand();
			},
			get command() {
				return snapshots.command();
			},
			commandPath: Object.freeze<[string, ...Array<string>]>([...route.commandPath]),
			commandPathOf: (definition: AnyCommandDefinition) => commandPathOf(rootNode, definition),
			parseCommandArgv: (path: ReadonlyArray<string>, commandArgv: ReadonlyArray<string>) =>
				parseCommandArgv(rootNode, path, commandArgv, snapshots.at),
			get args() {
				return bound.args;
			},
			get flags() {
				return bound.flags;
			},
			get sources() {
				return bound.sources;
			},
			signal,
			ctx: resolver.bag(prepared.hookContexts ?? extensions.flatMap((extension) => extension.use)),
			bindInput(payload: RunInputPayload) {
				bound = bindStructuredInput(resolvedNode, bound, payload);
			},
			bindText,
			stdin: output.io.stdin,
			stdout: output.io.stdout,
			stderr: output.io.stderr,
			defer(cleanup: () => void | PromiseLike<void>) {
				if (settingUp) {
					disposal.defer(cleanup);
				} else {
					deferFailureCleanup(extensionContext(), cleanup);
				}
			},
		}));

	return {
		context: extensionContext,
		bound: () => bound,
		hints,
		// Sends `never`: each `yield*` takes the value `awaited` asks for, and only `dispatchIn` sends.
		*before(): Generator<unknown, HandledByHook | undefined, never> {
			// Setups only configure, so their order cannot change what runs. Their cleanups share
			// the disposal stack with Contexts: a Context a setup pulled is disposed after it.
			settingUp = true;
			try {
				for (const extension of prepared.setupExtensions ?? extensions) {
					if (extension.hooks.setup) {
						yield* awaited(extension.hooks.setup(extensionContext()));
					}
				}
			} catch (error) {
				settingUp = false;
				// Flags are bound, so the selector still chooses how a setup failure renders. The setup
				// failure is the root cause: a failing selector or flush must not replace it.
				try {
					if (prepared.renderer) {
						output.choose(yield* awaited(prepared.renderer.select(extensionContext())));
					}
				} catch {
					// No renderer yet means the default below; a chosen one still renders the failure.
				}
				throw error;
			} finally {
				settingUp = false;
			}
			// After every setup, so the selector sees what setups bound; before any handler output.
			if (prepared.renderer) {
				output.choose(yield* awaited(prepared.renderer.select(extensionContext())));
			}
			const handler = selectHandler(prepared.handlers, parsed, resolvedNode === rootNode);
			if (handler) {
				yield* awaited(handler.run(extensionContext()));
				return { status: "handled", by: handler.by };
			}
			// Gates such as login checks precede only an action, never `--help` or a fallback.
			if (!resolvedNode.run) {
				return undefined;
			}
			// Arguments are bound once every hook has returned: a positional cannot follow an
			// omitted one, and two hooks may each supply one of a pair, in either order.
			const args = new Map<string, NonNullable<RunInputPayload["args"]>[string]>();
			for (const extension of prepared.defaultsExtensions ?? extensions) {
				if (!extension.hooks.defaults) {
					continue;
				}
				const defaults = yield* awaited(extension.hooks.defaults(extensionContext()));
				if (!defaults) {
					continue;
				}
				if (defaults.hints) {
					hints.push(defaults.hints);
				}
				const unset = unsetDefaults(resolvedNode, bound, defaults);
				bound = bindStructuredInput(resolvedNode, bound, { flags: unset.flags }, true);
				for (const [name, value] of Object.entries(unset.args ?? {})) {
					// The first listed wins.
					if (!args.has(name)) {
						args.set(name, value);
					}
				}
			}
			// Checked again: a later hook may have bound one of them itself meanwhile.
			const unset = [...args].filter(([name]) => {
				const source = bound.sources.args[name];
				return source === undefined || source === "default";
			});
			if (unset.length > 0) {
				bound = bindStructuredInput(resolvedNode, bound, { args: Object.fromEntries(unset) }, true);
			}
			// Every check passes before what a hook left for afterwards, such as a question.
			const afterChecks: Array<() => Awaitable<void>> = [];
			for (const extension of prepared.preRunExtensions ?? extensions) {
				if (!extension.hooks.preRun) {
					continue;
				}
				const after = yield* awaited(extension.hooks.preRun(extensionContext()));
				if (typeof after === "function") {
					afterChecks.push(after);
				}
			}
			for (const after of afterChecks) {
				yield* awaited(after());
			}
			return undefined;
		},
	};
}

/**
 * The values a `defaults` hook returned that the command takes and that have no value yet or only
 * their default, as text: anything the run gave, or an earlier hook bound, wins.
 */
function unsetDefaults(
	command: CommandNode,
	parsed: ArgvParseResult,
	defaults: ExtensionDefaults,
): RunInputPayload {
	return {
		args: unsetDefaultValues(
			defaults.args,
			(name) => command.args.some((arg) => arg.name === name),
			parsed.sources.args,
		),
		flags: unsetDefaultValues(
			defaults.flags,
			(name) => Object.hasOwn(command.effectiveFlags, name),
			parsed.sources.flags,
		),
	};
}

function unsetDefaultValues(
	values: ExtensionDefaults["args"],
	takes: (name: string) => boolean,
	sources: Readonly<Record<string, string>>,
) {
	return Object.fromEntries(
		Object.entries(values ?? {}).flatMap(([name, value]) =>
			value !== undefined &&
			takes(name) &&
			(sources[name] === undefined || sources[name] === "default")
				? [[name, Array.isArray(value) ? value.map(String) : String(value)]]
				: [],
		),
	);
}

// Brand check, not `Symbol.asyncIterator`: an action returning another async iterable is not streamed.
function isAsyncGenerator(value: unknown): value is AsyncGenerator {
	return Object.prototype.toString.call(value) === "[object AsyncGenerator]";
}

/** `events` only after a generator action started: its presence is what marks one. */
export function eventsOf(stream: ActionEventStream): { readonly events?: ReadonlyArray<unknown> } {
	return stream.events ? { events: Object.freeze(stream.events) } : {};
}
