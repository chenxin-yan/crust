import { contextRuntimeIn, definingOf, emptyContextBag } from "../api/context-keys.ts";
import type { AnyContextInstance } from "../api/context.ts";
import { bindings } from "../api/extension-keys.ts";
import type { Binding } from "../api/extension-keys.ts";
import type {
	ExtensionDefaults,
	ExtensionData,
	ExtensionInput,
	ExtensionSetupContext,
	ExtensionScope,
	ExtensionContext,
	InvocationOutcome,
	ParsedCommandArgv,
	ResultDecision,
} from "../api/extension.ts";
import { Diagnostic } from "../diagnostic.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import { parseArgs, validateParsed } from "../parsing/parser.ts";
import type { ArgvParseResult } from "../parsing/parser.ts";
import { applyOutputSchema, applySchemas } from "../parsing/schema.ts";
import { flagEntries, flagsMayDeclare } from "../parsing/spellings.ts";
import type { Awaitable, ExecuteOptions, InvocationIO, ParsedFlagValue } from "../types.ts";
import { createContextResolver } from "./context-resolver.ts";
import type { ContextResolver } from "./context-resolver.ts";
import type { AnyCommandDefinition, CrustCommandContext } from "./crust.ts";
import type { BoundHandler, ExtensionPlan } from "./extension-runtime.ts";
import { isExitCode } from "./failure-status.ts";
import { applications } from "./invocation.ts";
import type { Application, PreparedInvocation } from "./invocation.ts";
import type { InvocationOutput } from "./io.ts";
import { commandPathOf } from "./node.ts";
import type { CommandNode } from "./node.ts";
import { commandNotFound, missingCommand, resolveCommand, snapshotPaths } from "./router.ts";
import type { CommandRoute } from "./router.ts";
import { createSnapshotProjector } from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";

/** An invocation owns the matched prefix, including on a routing or parse failure. */
export interface ArgvInput {
	readonly argv: ReadonlyArray<string>;
	route?: CommandRoute;
	argvFailed?: boolean;
}

type InvocationInput = ArgvInput | { readonly resolved: ResolvedInput };

export interface ResolvedInput {
	argv: ReadonlyArray<string>;
	route: CommandRoute;
	parsed: ArgvParseResult;
}

function resolveArgvInput(root: CommandNode, input: ArgvInput): ResolvedInput {
	const { argv } = input;
	try {
		const route = resolveCommand(root, argv, true, input);
		input.route = route;
		return { argv, route, parsed: parseArgs(route.command, route.argv) };
	} catch (error) {
		input.argvFailed = true;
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
async function parseCommandArgv(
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

/** One invocation's snapshots, each projected when first read. */
interface LazySnapshots {
	readonly rootCommand: () => ExtensionContext["rootCommand"];
	readonly command: () => ExtensionContext["command"];
	readonly at: SnapshotAt;
}

/**
 * Lazy `rootCommand` / `command` projections. Most invocations read only the routed
 * command (help checks `hasAction`) or root metadata (version, update checks), so
 * `rootCommand` projects its children, and expands their deferred bodies, only when they
 * are read. Both share one cache, so the routed snapshot is the same object inside
 * the root projection.
 */
export function lazySnapshots(
	rootNode: CommandNode,
	command: CommandNode,
	commandPath: ReadonlyArray<string>,
): LazySnapshots {
	let project: ReturnType<typeof createSnapshotProjector> | undefined;
	const getProject = () => (project ??= createSnapshotProjector(rootNode));
	const at: SnapshotAt = (node, path) => {
		const snapshot = getProject()(node);
		// `unknownCommand(command, name)` reads it.
		snapshotPaths.set(snapshot, path);
		return snapshot;
	};
	return {
		rootCommand: () => getProject()(rootNode),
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
	handlers: ReadonlyMap<string, BoundHandler>,
	parsed: ArgvParseResult,
	command: CommandNode,
): BoundHandler | undefined {
	let first: BoundHandler | undefined;
	for (const flag of parsed.flagOrder) {
		const handler = handlers.get(flag);
		const value = parsed.flags[flag];
		if (
			!handler ||
			(handler.local && command.extensionFlags?.get(flag) !== handler.owner.id) ||
			value === undefined
		) {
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

/** Only the programmatic caller requests a buffer, and only when a generator starts. */
export interface ActionEventStream {
	readonly onEvent?: ExecuteOptions["onEvent"];
	readonly capture?: () => Array<unknown>;
}

/** One stderr warning for each deprecated command on the route and each deprecated flag argv gave. */
function warnDeprecated(
	route: CommandRoute,
	parsed: ArgvParseResult,
	report: InvocationIO["report"],
): void {
	for (const [index, node] of route.commands.entries()) {
		const { deprecated } = node.meta;
		if (deprecated !== undefined) {
			const command = route.commandPath.slice(0, index + 1).join(" ");
			report(
				new Diagnostic(
					warnDeprecated,
					"DEPRECATED_COMMAND",
					"warning",
					`Warning: command "${command}" is deprecated. ${deprecated}`,
					Object.freeze({ command }),
				),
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
			const flag = member ?? name;
			report(
				new Diagnostic(
					warnDeprecated,
					"DEPRECATED_FLAG",
					"warning",
					`Warning: flag "--${flag}" is deprecated. ${deprecated}`,
					Object.freeze({ flag }),
				),
			);
		}
	}
}

// Explicit disposal avoids Bun's per-bundle Node helper for await using (oven-sh/bun#49938).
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

function checkedExitCode(code: number, source: "action" | "onResult"): number {
	if (!isExitCode(code)) {
		const label = source === "action" ? `exitCode(${code})` : `onResult exitCode ${code}`;
		throw new RangeError(`${label}: expected an integer from 0 to 255.`);
	}
	return code;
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
	app: Application,
	onExtensionContext?: (contexts: HookContexts) => void,
	onFailure?: (
		error: CaughtError,
		// `undefined` when the application extends nothing.
		contexts: HookContexts | undefined,
	) => Promise<string | undefined>,
): Promise<
	| { status: "completed"; result: unknown; exitCode: number }
	| { status: "handled"; by: string; exitCode: 0 }
> {
	const { rootNode } = prepared;

	// Routing and syntax parsing — failures flow directly to the caller. Value errors
	// wait in `parsed.valueErrors` for `terminal()`, so a `--help` handler still wins.
	const { argv, route, parsed } =
		"argv" in input ? resolveArgvInput(rootNode, input) : input.resolved;
	const resolvedNode = route.command;
	const plan = resolvedNode.plan;
	if ("argv" in input) {
		warnDeprecated(route, parsed, output.io.report);
	}
	// An explicit zero also takes precedence over an Extension's default.
	let actionExitCode: number | undefined;

	const contexts = [...resolvedNode.contexts];
	const replacements = (provide ?? []).map(definingOf);
	contextRuntimeIn(replacements)?.mergeProvideReplacements(
		contexts,
		replacements,
		resolvedNode,
		route.commandPath.join(" "),
	);
	const resolver = createContextResolver(
		contexts,
		resolvedNode.flagContexts,
		output.routed,
		disposal,
		signal,
	);

	const snapshots = lazySnapshots(rootNode, resolvedNode, route.commandPath);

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
				ctx: resolver.bag(resolvedNode.demands),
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
				report: output.routed.report,
				exitCode: (code: number) => {
					actionExitCode = checkedExitCode(code, "action");
				},
			} satisfies CrustCommandContext;
			applications.set(context, app);
			// Streams exactly when the action's type says so: it returns an async generator itself,
			// not a promise of one, so `async () => watch()` returns the generator as its result.
			const returned = resolvedNode.run(context);
			result = isAsyncGenerator(returned) ? await drain(returned) : await returned;
		}
		// An actionless command's `undefined` result still meets its `.result()` contract.
		const checked = resolvedNode.outputSchema
			? await applyOutputSchema(resolvedNode.outputSchema, result)
			: result;
		if (resolvedNode.run) {
			const decision = hooks?.onResult && (await hooks.onResult(checked));
			const defaultCode = decision?.exitCode;
			if (defaultCode !== undefined) {
				const code = checkedExitCode(defaultCode, "onResult");
				actionExitCode ??= code;
			}
			if (output.renderer?.result) {
				output.renderer.result(checked);
			} else if (resolvedNode.print) {
				const stdout = output.routed.stdout;
				const text = await resolvedNode.print(checked, {
					args: validated.args,
					flags: validated.flags,
					stdout,
					get rootCommand() {
						return snapshots.rootCommand();
					},
				});
				if (typeof text === "string") {
					stdout(text);
				}
			} else if (decision?.print) {
				const { stdout, stderr } = output.routed;
				const text = await decision.print({ stdout, stderr });
				if (typeof text === "string") {
					stdout(text);
				}
			}
		}
		return checked;
	};

	/** Deliver each yielded event live and return the generator's `return` value. */
	// oxlint-disable-next-line quality/no-unknown-returns -- `drain` returns the erased generator's completion value, not one of its yielded events; dispatch may further validate or replace that value.
	const drain = async (generator: AsyncGenerator): Promise<unknown> => {
		const events = stream.capture?.();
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
				events?.push(step.value);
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

	const hooks = plan?.hooks(
		plan,
		rootNode,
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
		onExtensionContext?.(hooks.contexts);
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
			const isGroup = resolvedNode.children.byName.size > 0;
			if (handled) {
				outcome = handled;
			} else if (!resolvedNode.run && (hooks?.noAction || isGroup)) {
				// A command without an action checks its input as one with an action does. A group typed
				// bare shows help or names its commands, as cobra does, even when a required value is
				// missing; typed `run()` input is code, whose required values TypeScript enforces.
				const bareGroup = isGroup && "argv" in input && route.argv.length === 0;
				if (!bareGroup) {
					await validate();
				}
				if (!hooks?.noAction) {
					throw missingCommand(resolvedNode);
				}
				const owner = hooks.noAction;
				await owner.hooks.noAction(hooks.contexts.get(owner));
				outcome = { status: "handled", by: owner.id };
			} else {
				const result = await terminal();
				outcome = { status: "completed", result };
			}
		} catch (error) {
			// A failing selector leaves no renderer: the failure and the output waiting for it render by default.
			if (!output.renderer) {
				output.choose(undefined);
			}
			const by = await onFailure?.(error, hooks?.contexts);
			outcome = by === undefined ? { status: "failed", error } : { status: "failed", error, by };
		}

		// Frozen so a mutating post-run hook cannot rewrite the outcome Core
		// trusts below (e.g. flipping "failed" to "completed" to mask an error).
		Object.freeze(outcome);

		// Here, not with the other hooks: a fire-and-forget pull a `postRun` hook leaves behind
		// meets the resolver's cleanup below, with no wait in between.
		let postRunFailure: { error: CaughtError } | undefined;
		if (hooks) {
			for (const extension of hooks.postRun) {
				if (!hooks.contexts.entered(extension)) {
					continue;
				}
				try {
					await extension.hooks.postRun(hooks.contexts.get(extension), outcome);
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
		: { status: "completed", result: outcome.result, exitCode: actionExitCode ?? 0 };
}

/** One invocation's Extension hooks around its action: what `dispatchIn` runs for an application with Extensions. */
export interface InvocationHooks extends Pick<ExtensionPlan, "noAction" | "postRun"> {
	readonly onResult: ((result: unknown) => Promise<ResultDecision | undefined>) | undefined;
	readonly contexts: HookContexts;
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

function ownedFlags(owner: ExtensionData, root: boolean, input: ExtensionInput) {
	const flags: Record<string, ParsedFlagValue> = {};
	Object.setPrototypeOf(flags, null);
	const expose = (name: string) => {
		if (Object.hasOwn(input.flags, name) && !Object.hasOwn(flags, name)) {
			// Bindings replace the parsed record, even while a hook holds this view.
			Object.defineProperty(flags, name, { enumerable: true, get: () => input.flags[name] });
		}
	};
	for (const name of Object.keys(root ? owner.flags : owner.globalFlags)) {
		expose(name);
	}
	for (const factory of contextRuntimeIn(owner.use)?.declaredContextFactories(owner.use) ?? []) {
		for (const name of Object.keys(factory.ownedFlags)) {
			expose(name);
		}
	}
	return Object.freeze(flags);
}

export interface HookContexts {
	readonly plan: ExtensionPlan;
	/** Only a failed setup limits which scopes have been entered. */
	setupFailure?: ExtensionData;
	readonly entered: (owner: ExtensionData) => boolean;
	/** A stable key for this Extension's invocation-local state from setup through onError. */
	readonly get: (owner: ExtensionData) => ExtensionSetupContext;
	defer?: ExtensionSetupContext["defer"] | undefined;
	readonly resultContext: (owner: ExtensionData) => Omit<ExtensionContext, keyof InvocationIO>;
}

/** Shared by normal dispatch and argv failures, which have no binding or resolver. */
export function createHookContexts(
	plan: ExtensionPlan,
	rootNode: CommandNode,
	argv: ReadonlyArray<string>,
	routePath: readonly [string, ...Array<string>],
	snapshots: LazySnapshots,
	signal: AbortSignal,
	output: InvocationOutput,
	input: ExtensionInput,
	state: Binding | null,
	resolver?: ContextResolver,
): HookContexts {
	const commandPath = Object.freeze<[string, ...Array<string>]>([...routePath]);
	const cache = new Map<ExtensionData, ExtensionSetupContext>();
	const create = <T extends object>(owner: ExtensionData, extra: T) => {
		let flags: ReturnType<typeof ownedFlags> | undefined;
		const placement = plan.scopes?.get(owner);
		const boundary = placement?.command ?? rootNode;
		const depth = placement?.depth ?? 1;
		let scope: ExtensionScope | undefined;
		const attachment = () => {
			if (!scope) {
				const path = Object.freeze<[string, ...Array<string>]>([
					commandPath[0],
					...commandPath.slice(1, depth),
				]);
				scope = Object.freeze({
					path,
					get command() {
						return snapshots.at(boundary, path);
					},
				});
			}
			return scope;
		};
		return Object.freeze({
			get scope() {
				return attachment();
			},
			...extra,
			argv,
			get rootCommand() {
				return snapshots.rootCommand();
			},
			get command() {
				return snapshots.command();
			},
			commandPath,
			commandPathOf: (definition: AnyCommandDefinition) => {
				if (placement?.definition === definition) {
					return attachment().path;
				}
				const relative = commandPathOf(boundary, definition);
				if (!relative || depth === 1) {
					return relative;
				}
				return Object.freeze<[string, ...Array<string>]>([
					...attachment().path,
					...relative.slice(1),
				]);
			},
			parseCommandArgv: (target: ReadonlyArray<string>, commandArgv: ReadonlyArray<string>) =>
				parseCommandArgv(rootNode, target, commandArgv, snapshots.at),
			input,
			get flags() {
				return (flags ??= ownedFlags(owner, commandPath.length === depth, input));
			},
			signal,
			ctx: resolver
				? resolver.bag(owner.use)
				: (contextRuntimeIn(owner.use)?.unavailableContext() ?? emptyContextBag()),
		});
	};
	const contexts: HookContexts = {
		plan,
		entered: (owner) =>
			!contexts.setupFailure ||
			(plan.scopes?.get(owner)?.depth ?? 1) <=
				(plan.scopes?.get(contexts.setupFailure)?.depth ?? 1),
		resultContext: (owner) => create(owner, {}),
		get(owner) {
			let ctx = cache.get(owner);
			if (!ctx) {
				ctx = create(owner, {
					stdin: output.io.stdin,
					stdout: output.io.stdout,
					stderr: output.io.stderr,
					report: output.io.report,
					defer(cleanup: () => void | PromiseLike<void>) {
						if (!contexts.defer) {
							throw new CrustError(
								"DEFINITION",
								"Extension cleanup can only be registered while Extension setups or onError hooks run.",
								{ subject: "extension", reason: "extension-defer-after-setup" },
							);
						}
						contexts.defer(cleanup);
					},
				});
				bindings.set(ctx, state);
				cache.set(owner, ctx);
			}
			return ctx;
		},
	};
	return contexts;
}

/** The Extension hooks of one invocation `dispatchIn` resolved and parsed. */
export function extensionHooks(
	plan: ExtensionPlan,
	rootNode: CommandNode,
	argv: ReadonlyArray<string>,
	route: CommandRoute,
	parsed: ArgvParseResult,
	output: InvocationOutput,
	signal: AbortSignal,
	disposal: AsyncDisposableStack,
	resolver: ContextResolver,
	snapshots: LazySnapshots,
): InvocationHooks {
	const { setup, defaults, preRun, handlers, renderer } = plan;
	// `bindInput` and `bindText` add to this; hooks and `terminal()` read it live.
	const state: Binding = { command: route.command, parsed };
	const hints: InvocationHooks["hints"] = [];
	const resolvedNode = route.command;
	const input = Object.freeze({
		get args() {
			return state.parsed.args;
		},
		get flags() {
			return state.parsed.flags;
		},
		get sources() {
			return state.parsed.sources;
		},
	});
	const contexts = createHookContexts(
		plan,
		rootNode,
		argv,
		route.commandPath,
		snapshots,
		signal,
		output,
		input,
		state,
		resolver,
	);

	async function onResult(result: unknown) {
		for (const extension of plan.onResult) {
			const decision = await extension.hooks.onResult(result, contexts.resultContext(extension));
			if (decision !== undefined) {
				return decision;
			}
		}
		return undefined;
	}

	return {
		noAction: plan.noAction,
		onResult: plan.onResult.length ? onResult : undefined,
		postRun: plan.postRun,
		contexts,
		bound: () => state.parsed,
		hints,
		// Sends `never`: each `yield*` takes the value `awaited` asks for, and only `dispatchIn` sends.
		*before(): Generator<unknown, HandledByHook | undefined, never> {
			// Setups only configure, so their order cannot change what runs. Their cleanups share
			// the disposal stack with Contexts: a Context a setup pulled is disposed after it.
			contexts.defer = (cleanup) => disposal.defer(cleanup);
			try {
				for (const extension of setup) {
					try {
						yield* awaited(extension.hooks.setup(contexts.get(extension)));
					} catch (error) {
						contexts.setupFailure = extension;
						throw error;
					}
				}
			} catch (error) {
				contexts.defer = undefined;
				// Flags are bound, so the selector still chooses how a setup failure renders. The setup
				// failure is the root cause: a failing selector or flush must not replace it.
				try {
					if (renderer) {
						output.choose(yield* awaited(renderer.hooks.renderer(contexts.get(renderer))));
					}
				} catch {
					// No renderer yet means the default below; a chosen one still renders the failure.
				}
				throw error;
			} finally {
				contexts.defer = undefined;
			}
			// After every setup, so the selector sees what setups bound; before any handler output.
			if (renderer) {
				output.choose(yield* awaited(renderer.hooks.renderer(contexts.get(renderer))));
			}
			const handler = selectHandler(handlers, parsed, resolvedNode);
			if (handler) {
				yield* awaited(handler.run(contexts.get(handler.owner)));
				return { status: "handled", by: handler.owner.id };
			}
			// Gates such as login checks precede only an action, never `--help` or a fallback.
			if (!resolvedNode.run) {
				return undefined;
			}
			if (defaults.length) {
				state.defaults = { hints };
				try {
					for (const extension of defaults) {
						yield* awaited(extension.hooks.defaults(contexts.get(extension)));
					}
					state.defaults.positionals?.commit();
				} finally {
					state.defaults = undefined;
				}
			}
			// Every check passes before what a hook left for afterwards, such as a question.
			const afterChecks: Array<() => Awaitable<void>> = [];
			for (const extension of preRun) {
				const after = yield* awaited(extension.hooks.preRun(contexts.get(extension)));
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

// Brand check, not `Symbol.asyncIterator`: an action returning another async iterable is not streamed.
function isAsyncGenerator(value: unknown): value is AsyncGenerator {
	return Object.prototype.toString.call(value) === "[object AsyncGenerator]";
}
