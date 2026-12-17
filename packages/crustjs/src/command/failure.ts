import type { ExtensionData } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import { recoverArgvFlags, sourceRecord } from "../parsing/parser.ts";
import type { Awaitable } from "../types.ts";
import { argvFailures, createHookContexts, lazySnapshots } from "./dispatch.ts";
import type { HookContexts } from "./dispatch.ts";
import type { ExtensionPlan } from "./extension-runtime.ts";
import { cancellationCleanupFailures, isObjectLike, isSuppressedError } from "./failure-status.ts";
import type { InvocationOutput } from "./io.ts";
import type { CommandNode } from "./node.ts";
import { resolveCommand } from "./router.ts";
import type { CommandRoute } from "./router.ts";

/**
 * The underlying failures of one caught value: `SuppressedError` chains and
 * `AggregateError`s contribute their members, not their own boilerplate message,
 * so a disposal failure never renders as a bare `Error: `. A member that cannot be
 * read, and the cut-off when there are too many, become marker `Error`s.
 */
function failureMembers(error: CaughtError): Array<CaughtError> {
	const members: Array<CaughtError> = [];
	// Arbitrary thrown values: every read below may hit a throwing getter or Proxy
	// trap, and members may reference their container, so each node is visited
	// inside its own try with an identity guard. A shared node budget bounds both
	// depth and width without cutting off ordinary linear disposal chains. Reads
	// count too, so unreadable members cannot bypass the budget.
	const seen = new Set<object>();
	let remaining = 256;
	let truncated = false;
	const visitMember = (read: () => CaughtError): void => {
		if (truncated) {
			return;
		}
		if (remaining === 0) {
			truncated = true;
			members.push(new Error("[additional failures omitted]"));
			return;
		}
		remaining--;
		let member: CaughtError;
		try {
			member = read();
		} catch {
			members.push(new Error("[unreadable failure]"));
			return;
		}
		visit(member);
	};
	const visit = (value: CaughtError): void => {
		try {
			if (isObjectLike(value)) {
				if (seen.has(value)) {
					return;
				}
				seen.add(value);
			}
			const before = members.length;
			if (isSuppressedError(value)) {
				visitMember(() => value.error);
				visitMember(() => value.suppressed);
				if (members.length > before) {
					return;
				}
			} else if (value instanceof AggregateError) {
				// Only a genuine AggregateError expands: an ordinary error that happens to
				// carry an `errors` array keeps its own message. The property is writable,
				// so a hostile value may have replaced the array.
				const errors: unknown = value.errors;
				if (Array.isArray(errors)) {
					for (let index = 0; index < errors.length; index++) {
						visitMember(() => errors[index]);
						if (truncated) {
							break;
						}
					}
					if (members.length > before) {
						return;
					}
				}
			}
			// Empty containers stand for themselves rather than rendering nothing.
			members.push(value);
		} catch {
			members.push(new Error("[unreadable failure]"));
		}
	};
	visitMember(() => error);
	return members;
}

/** The text Core renders for one underlying failure. */
function failureMessage(failure: CaughtError): string {
	try {
		// Coerce inside the try: a message object's toString may throw.
		return String((failure instanceof Error && failure.message) || failure);
	} catch {
		return "[unreadable failure]";
	}
}

/** One `label: message` line per underlying failure (see {@link failureMembers}). */
export function describeFailure(error: CaughtError, label = "Error"): string {
	return failureMembers(error)
		.map((failure) => `${label}: ${failureMessage(failure)}`)
		.join("\n");
}

/** Routing or reading argv is what failed: the fallback context recovers flags, and the selector runs, for these alone. */
function isArgvFailure(error: CaughtError): boolean {
	return (
		error instanceof CrustError &&
		(error.is("PARSE") || error.is("COMMAND_NOT_FOUND")) &&
		argvFailures.has(error)
	);
}

/** Recover argv once for all hooks when dispatch failed before building their contexts. */
function unavailableExtensionContexts(
	error: CaughtError,
	argv: ReadonlyArray<string>,
	rootNode: CommandNode,
	output: InvocationOutput,
	signal: AbortSignal,
): HookContexts {
	// Routing is pure, so redoing it recovers the command whose argv failed to parse; a word
	// that names no subcommand ends it at the last command it matched.
	let route: CommandRoute | undefined;
	try {
		route = resolveCommand(rootNode, argv, false, true);
	} catch {
		// A command on the route cannot be built: the root stands in.
	}
	// What the command line still gave, read now, before any hook runs, and only when routing or
	// reading argv is what failed.
	const given =
		route && isArgvFailure(error) ? recoverArgvFlags(route.command, route.argv) : undefined;
	const path = route?.commandPath ?? ([rootNode.meta.name] as const);
	const snapshots = lazySnapshots(rootNode, route?.command ?? rootNode, path);
	const input = Object.freeze({
		args: Object.freeze({}),
		flags: given?.flags ?? Object.freeze({}),
		sources: given?.sources ?? Object.freeze({ args: sourceRecord([]), flags: sourceRecord([]) }),
	});
	return createHookContexts(rootNode, argv, path, snapshots, signal, output, input, null);
}

/**
 * Render one failure: every Extension onError hook sees it, then the selected Renderer's `error`,
 * else the first function a hook returned, else Core's default prints it.
 */
export async function renderFailure(
	plan: ExtensionPlan,
	error: CaughtError,
	argv: ReadonlyArray<string>,
	rootNode: CommandNode,
	output: InvocationOutput,
	signal: AbortSignal,
	contexts: HookContexts | undefined,
): Promise<string | undefined> {
	// What `defer` registers while onError hooks run; run once the failure rendered, last first.
	const cleanups: Array<() => void | PromiseLike<void>> = [];
	// Reuse the dispatch context so per-invocation identity (e.g. WeakMap keys
	// set in preRun) survives into onError. During dispatch its Contexts remain
	// live through postRun; errors raised after cleanup see the closed resolver.
	// The synthetic fallback exists only for failures before a context was built.
	const context = (owner: ExtensionData) => {
		contexts ??= unavailableExtensionContexts(error, argv, rootNode, output, signal);
		contexts.defer ??= (cleanup) => {
			cleanups.push(cleanup);
		};
		return contexts.get(owner);
	};

	try {
		// Every hook sees the error before anything prints it.
		let print: { by: string; run: () => Awaitable<void> } | undefined;
		try {
			for (const extension of plan.onError) {
				const run = await extension.hooks.onError(error, context(extension));
				if (typeof run === "function") {
					print ??= { by: extension.id, run };
				}
			}
		} catch {
			// A hook that throws ends the chain, and the failure renders as if no hook returned a function.
			print = undefined;
		}
		// Routing or reading argv failed before the selector ran: it chooses from the flags argv gave,
		// after the hooks, as it runs after setups otherwise, so what they set up (such as the color
		// variables) applies to the renderer it builds.
		if (plan.renderer && !output.renderer && isArgvFailure(error)) {
			try {
				output.choose(await plan.renderer.hooks.renderer(context(plan.renderer)));
			} catch {
				// Core's default renders the failure.
			}
		}
		if (contexts) {
			contexts.defer = undefined;
		}
		// A user abort is not an error to report unless an onError hook prints it. Cleanup
		// that failed while unwinding it goes to the Renderer's `cleanup`: its `error` never
		// receives a cancellation.
		const cleanupFailures = cancellationCleanupFailures(error);
		try {
			if (!cleanupFailures && output.renderer?.error) {
				output.renderer.error(error);
				return undefined;
			}
			if (print) {
				await print.run();
				return print.by;
			}
		} catch {
			// Rendering must not hide the original invocation failure.
		}
		return renderPlainFailure(error, output, cleanupFailures);
	} finally {
		for (const cleanup of cleanups.toReversed()) {
			try {
				await cleanup();
			} catch (cleanupError) {
				try {
					renderCleanupFailure(cleanupError, output, "Cleanup failed");
				} catch {
					// A failed report must not stop the cleanups after it.
				}
			}
		}
	}
}

/**
 * Core's default for a failure: `cleanupFailures`, what {@link cancellationCleanupFailures} found
 * for it, each as a cleanup failure, else the failure itself. All an application without an
 * Extension renders.
 */
function renderPlainFailure(
	error: CaughtError,
	output: InvocationOutput,
	cleanupFailures: ReadonlyArray<CaughtError> | undefined,
): undefined {
	if (cleanupFailures) {
		for (const failure of cleanupFailures) {
			renderCleanupFailure(failure, output, "Error");
		}
		return undefined;
	}
	output.io.stderr(describeFailure(error));
	return undefined;
}

/**
 * {@link renderPlainFailure} for an application without an Extension. A promise, as the Extensions'
 * {@link renderFailure} returns: the action's Contexts stay constructible for the same turns after
 * the report, before dispatch disposes them.
 */
export async function renderCoreFailure(
	error: CaughtError,
	output: InvocationOutput,
): Promise<undefined> {
	return renderPlainFailure(error, output, cancellationCleanupFailures(error));
}

/** Render each underlying cleanup failure through the Renderer's `cleanup`, else as Core's `label: message` lines. */
export function renderCleanupFailure(
	error: CaughtError,
	output: InvocationOutput,
	label: string,
): void {
	const renderer = output.renderer;
	if (!renderer?.cleanup) {
		output.io.stderr(describeFailure(error, label));
		return;
	}
	for (const failure of failureMembers(error)) {
		try {
			renderer.cleanup(failure);
		} catch {
			// A failing renderer must never hide the cleanup failure.
			output.io.stderr(`${label}: ${failureMessage(failure)}`);
		}
	}
}
