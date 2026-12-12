import { contextRuntimeIn, emptyContextBag } from "../api/context-keys.ts";
import type { BindTextInput, ExtensionSetupContext } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import { recoverArgvFlags, sourceRecord } from "../parsing/parser.ts";
import type { Awaitable } from "../types.ts";
import type { AnyCommandDefinition } from "./crust.ts";
import {
	argvFailures,
	deferFailureCleanup,
	failureCleanups,
	parseCommandArgv,
	lazySnapshots,
} from "./dispatch.ts";
import type { PreparedInvocation } from "./invocation.ts";
import type { InvocationOutput } from "./io.ts";
import { commandPathOf } from "./node.ts";
import { resolveCommand } from "./router.ts";
import type { CommandRoute } from "./router.ts";

export const EXIT_CODE_CANCELLED = 130;

export function isAbortError(error: CaughtError): error is Error {
	if (!(error instanceof Error)) {
		return false;
	}
	return error.name === "AbortError";
}

/** The cancellation the process stdout writer throws once its reader is gone (`cli | head`). */
export function stdoutClosed(error: CaughtError): Error | undefined {
	try {
		// The action's own `await using` may have failed while unwinding it: the cancellation is the suppressed side.
		const seen = new Set<object>();
		let current = error;
		while (isSuppressedError(current) && !seen.has(current)) {
			seen.add(current);
			current = current.suppressed;
		}
		if (isAbortError(current) && current.cause === "SIGPIPE") {
			return current;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
	}
	return undefined;
}

/**
 * Structural: down-level bundles can implement `await using` with a plain `Error`
 * carrying `error`/`suppressed`, so `instanceof SuppressedError` cannot be used.
 */
export function isSuppressedError(
	error: CaughtError,
): error is { error: unknown; suppressed: unknown } {
	return (
		isObjectLike(error) &&
		"error" in error &&
		"suppressed" in error &&
		// Callers guard the getter with try.
		"name" in error &&
		error.name === "SuppressedError"
	);
}

/**
 * A failure is cancellation when it is an `AbortError`, or a `SuppressedError` whose
 * `suppressed` side is cancellation: cleanup that failed while unwinding it. Returns
 * those cleanup failures (outermost first), or `undefined` when it is not cancellation.
 */
function cancellationCleanupFailures(error: CaughtError): Array<CaughtError> | undefined {
	const failures: Array<CaughtError> = [];
	const seen = new Set<object>();
	try {
		let current = error;
		while (!isAbortError(current)) {
			if (!isSuppressedError(current) || seen.has(current)) {
				return undefined;
			}
			seen.add(current);
			failures.push(current.error);
			current = current.suppressed;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
		return undefined;
	}
	return failures;
}

function isObjectLike(value: CaughtError): value is object {
	return typeof value === "object" && value !== null;
}

/** Errors in how the CLI was called rather than in the work: exit 2, as `rg`, `grep`, and argparse do. */
const USAGE_ERROR_CODES: ReadonlySet<string> = /* @__PURE__ */ new Set([
	"PARSE",
	"VALIDATION",
	"COMMAND_NOT_FOUND",
]);

/**
 * The exit code of a failed invocation: `cancelledExitCode` for cancellation, the thrown
 * value's own non-zero integer `exitCode` (e.g. a child process error), `2` for a usage error, else `1`.
 */
export function failureExitCode(
	error: CaughtError,
	cancelledExitCode: number = EXIT_CODE_CANCELLED,
): number {
	if (cancellationCleanupFailures(error) !== undefined) {
		return cancelledExitCode;
	}
	try {
		// SAFETY: structural probe of an arbitrary thrown value; a throwing getter falls through to 1.
		const code = isObjectLike(error) ? (error as { exitCode?: unknown }).exitCode : undefined;
		// A failure never exits 0 (a shell keeps only the low byte, so 256 reads as 0), and
		// `process.exitCode` rejects anything but a safe integer.
		if (typeof code === "number" && Number.isSafeInteger(code) && code % 256 !== 0) {
			return code;
		}
		if (error instanceof CrustError && USAGE_ERROR_CODES.has(error.code)) {
			return 2;
		}
	} catch {
		// Not readable: the failure keeps the generic code.
	}
	return 1;
}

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

function noopBindText(payload: BindTextInput): void;
function noopBindText(payload: BindTextInput, options: { readonly validate: true }): Promise<void>;
function noopBindText(
	_payload: BindTextInput,
	options?: { readonly validate?: true | undefined },
): void | Promise<void> {
	if (options?.validate) {
		return Promise.resolve();
	}
}

/** Routing or reading argv is what failed: the fallback context recovers flags, and the selector runs, for these alone. */
function isArgvFailure(error: CaughtError): boolean {
	return (
		error instanceof CrustError &&
		(error.is("PARSE") || error.is("COMMAND_NOT_FOUND")) &&
		argvFailures.has(error)
	);
}

/** The context onError hooks see for a failure before dispatch built one. */
function unavailableExtensionContext(
	error: CaughtError,
	argv: ReadonlyArray<string>,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
): ExtensionSetupContext {
	// A hook can only name a Context its Extension uses, so with none there is none to refuse.
	const unavailableContext =
		contextRuntimeIn(
			prepared.extensions.flatMap((extension) => extension.use),
		)?.unavailableContext() ?? emptyContextBag();
	// Routing is pure, so redoing it recovers the command whose argv failed to parse; a word
	// that names no subcommand ends it at the last command it matched.
	let route: CommandRoute | undefined;
	try {
		route = resolveCommand(prepared.rootNode, argv, false, true);
	} catch {
		// A command on the route cannot be built: the root stands in.
	}
	// What the command line still gave, read now, before any hook runs, and only when routing or
	// reading argv is what failed.
	const given =
		route && isArgvFailure(error) ? recoverArgvFlags(route.command, route.argv) : undefined;
	const snapshots = lazySnapshots(
		prepared,
		route?.command ?? prepared.rootNode,
		route?.commandPath ?? [prepared.rootNode.meta.name],
	);
	const commandPath: readonly [string, ...Array<string>] = Object.freeze(
		route ? [...route.commandPath] : [prepared.rootNode.meta.name],
	);
	const context: ExtensionSetupContext = Object.freeze({
		argv,
		get rootCommand() {
			return snapshots.rootCommand();
		},
		get command() {
			return snapshots.command();
		},
		commandPath,
		commandPathOf: (definition: AnyCommandDefinition) =>
			commandPathOf(prepared.rootNode, definition),
		parseCommandArgv: (path, commandArgv) =>
			parseCommandArgv(prepared.rootNode, path, commandArgv, snapshots.at),
		args: Object.freeze({}),
		flags: given?.flags ?? Object.freeze({}),
		sources: given?.sources ?? Object.freeze({ args: sourceRecord([]), flags: sourceRecord([]) }),
		signal,
		stdin: output.io.stdin,
		stdout: output.io.stdout,
		stderr: output.io.stderr,
		// No action runs after a failure this early, so there is nothing to bind.
		bindInput() {},
		bindText: noopBindText,
		ctx: unavailableContext,
		defer: (cleanup) => deferFailureCleanup(context, cleanup),
	} satisfies ExtensionSetupContext);
	return context;
}

/**
 * Render one failure: every Extension onError hook sees it, then the selected Renderer's `error`,
 * else the first function a hook returned, else Core's default prints it.
 */
export async function renderFailure(
	error: CaughtError,
	argv: ReadonlyArray<string>,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
	extensionContext: (() => ExtensionSetupContext) | undefined,
): Promise<string | undefined> {
	// What `defer` registers while onError hooks run; run once the failure rendered, last first.
	const cleanups: Array<() => void | PromiseLike<void>> = [];
	// Reuse the dispatch context so per-invocation identity (e.g. WeakMap keys
	// set in preRun) survives into onError. During dispatch its Contexts remain
	// live through postRun; errors raised after cleanup see the closed resolver.
	// The synthetic fallback exists only for failures before a context was built.
	let built: ExtensionSetupContext | undefined;
	// Built only when the selector or an onError hook is there to read it.
	const context = () => {
		if (!built) {
			built =
				extensionContext?.() ?? unavailableExtensionContext(error, argv, prepared, output, signal);
			failureCleanups.set(built, cleanups);
		}
		return built;
	};

	try {
		// Every hook sees the error before anything prints it.
		let print: { by: string; run: () => Awaitable<void> } | undefined;
		try {
			for (const extension of prepared.extensions) {
				if (!extension.hooks?.onError) {
					continue;
				}
				const run = await extension.hooks.onError(error, context());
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
		if (prepared.renderer && !output.renderer && isArgvFailure(error)) {
			try {
				output.choose(await prepared.renderer.select(context()));
			} catch {
				// Core's default renders the failure.
			}
		}
		if (built) {
			failureCleanups.delete(built);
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
