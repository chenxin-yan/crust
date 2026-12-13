import { isSignalIgnored } from "@crustjs/utils/signals";
import { withAmbientTerminalIO, withProcessTerminalSignal } from "@crustjs/utils/terminal";

import type { ExtensionSetupContext } from "../api/extension.ts";
import type { CaughtError } from "../errors.ts";
import type { ExecuteOptions } from "../types.ts";
import type { CrustCommandContext } from "./crust.ts";
import { dispatch } from "./dispatch.ts";
import {
	EXIT_CODE_CANCELLED,
	failureExitCode,
	isAbortError,
	isSuppressedError,
	stdoutClosed,
} from "./failure-status.ts";
import { describeFailure, renderCleanupFailure, renderCoreFailure } from "./failure.ts";
import { applications, prepareInvocation } from "./invocation.ts";
import type { Application, PreparedInvocation } from "./invocation.ts";
import { processOutput, outputStream, inputStream } from "./io.ts";

/**
 * Snapshot subprocess protocol used by first-party build tooling.
 *
 * When set to a non-empty file path, `.execute()` prepares the command tree,
 * validates its documentation sections, optionally runs Extension build hooks when the
 * build output directory is set, writes its final JSON snapshot and Build Report, and exits
 * without dispatching a Command Action. In-process callers use `Crust.snapshot()`.
 *
 * Only source entries run by `crust build` honor it: finished Bun/Node bundles define
 * `__CRUST_BUILT__` and compile the protocol out.
 */
export const SNAPSHOT_PATH_ENV = "CRUST_INTERNAL_SNAPSHOT_PATH";

/** A signal this soon after the first is the same one relayed by a parent process or a group kill. */
const RELAYED_SIGNAL_WINDOW_MS = 50;
/** 128 + SIGPIPE: what a process killed by the signal reports. Node and Bun ignore SIGPIPE, so none dies by it. */
const EXIT_CODE_STDOUT_CLOSED = 141;
/** Signals `execute()` turns into cancellation: the abort message and the 128+n exit code. */
const CANCELLING_SIGNAL_NAMES = ["SIGINT", "SIGTERM"] as const;
type CancellingSignal = (typeof CANCELLING_SIGNAL_NAMES)[number];
const CANCELLING_SIGNALS: Readonly<
	Record<CancellingSignal, { readonly message: string; readonly exitCode: number }>
> = {
	SIGINT: { message: "Interrupted by SIGINT.", exitCode: EXIT_CODE_CANCELLED },
	SIGTERM: { message: "Terminated by SIGTERM.", exitCode: 143 },
};

/** The signal the latest signal-cancelled `execute()` re-raises once the event loop drains. */
let pendingSignalExit: { name: CancellingSignal; exitCode: number } | undefined;

// `beforeExit` fires only when the event loop drains, never after `process.exit()`, so the
// caller's code after `execute()` runs first, and an explicit exit or a changed
// `process.exitCode` keeps the caller's choice.
function exitBySignal(): void {
	const pending = pendingSignalExit;
	pendingSignalExit = undefined;
	if (
		pending &&
		process.exitCode === pending.exitCode &&
		process.listenerCount(pending.name) === 0
	) {
		process.kill(process.pid, pending.name);
	}
}

/** Explicitly injected IO opts an invocation into the ambient terminal scope. */
function hasInjectedIO(io: ExecuteOptions["io"]): boolean {
	return io !== undefined && Object.keys(io).length > 0;
}

let entry: WeakRef<Application> | undefined;

/** The validated package bin that owns this action's build artifacts, never a different app of the same name. */
export function builtEntryName(context: CrustCommandContext): string | undefined {
	if (typeof __CRUST_ENTRY__ === "undefined") {
		return undefined;
	}
	const app = applications.get(context);
	return app && entry?.deref() === app ? __CRUST_ENTRY__ : undefined;
}

/** Terminal CLI boundary: render failures and set the process exit status. */
export async function executeInvocation(
	app: Application,
	options: ExecuteOptions | undefined,
): Promise<number> {
	const { node, materialize: materializeCommandDefinition } = app;
	// The snapshot subprocess exits at the first execute(). A nested app can reuse its name.
	if (
		typeof __CRUST_BUILT__ !== "undefined" &&
		typeof __CRUST_ENTRY__ !== "undefined" &&
		node.meta.name === __CRUST_ENTRY__
	) {
		entry ??= new WeakRef(app);
	}
	// TODO: Bun drops a leading `--` from process.argv when running a script, so `bun cli.ts -- --x`
	// arrives as `--x` (https://github.com/oven-sh/bun/issues/13984). Crust cannot recover it here;
	// guide/arguments-and-flags.mdx documents the `-- --` workaround. Drop that callout once fixed.
	// Copied now: dispatch reads it, and an `onError` fallback reads it again after awaits.
	const argv = options?.argv ? [...options.argv] : process.argv.slice(2);
	const stdoutSink = options?.io?.stdout ?? processOutput(1);
	const stderr = outputStream(options?.io?.stderr ?? processOutput(2));
	// One controller per invocation so SIGINT, SIGTERM and a caller signal share `ctx.signal`.
	const controller = new AbortController();
	const signal = options?.signal
		? AbortSignal.any([options.signal, controller.signal])
		: controller.signal;
	// Tested by the `if` itself: `crust build` defines `__CRUST_BUILT__` as `true`, the test folds
	// to `false`, and a bundler drops the branch with its import. Through a variable, esbuild keeps it.
	if (typeof __CRUST_BUILT__ === "undefined") {
		const snapshotPath = process.env[SNAPSHOT_PATH_ENV];
		if (snapshotPath) {
			try {
				// Build-only (crust build sets the path), so every other run skips loading it.
				const { writeSnapshotProtocol } = await import("./snapshot-protocol.ts");
				await writeSnapshotProtocol(node, snapshotPath, materializeCommandDefinition);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				stderr(message);
				return process.exit(1);
			}
			return process.exit(0);
		}
	}

	// Injected `io` marks an in-process host (tests, `@crustjs/testing`): it must survive a
	// cancelling signal, so it gets only the exit code.
	const inProcess = hasInjectedIO(options?.io);
	// The latest execute() decides how the process ends.
	pendingSignalExit = undefined;
	process.removeListener("beforeExit", exitBySignal);
	const invoke = async (): Promise<number> => {
		let prepared: PreparedInvocation;
		try {
			prepared = prepareInvocation(node, materializeCommandDefinition);
		} catch (error) {
			// Extension-application failures render directly: hooks belong to
			// Extensions that just failed to apply.
			if (!isAbortError(error)) {
				stderr(describeFailure(error));
			}
			return failureExitCode(error);
		}

		// Persistent, not `once`: spinner-style one-shot listeners re-raise SIGINT only when nobody listens.
		let interruptedAt = Number.NEGATIVE_INFINITY;
		// A caller's `options.signal` abort keeps 130 even when a signal arrives after it.
		let cancelledExitCode: number = EXIT_CODE_CANCELLED;
		let cancelledBy: CancellingSignal | "SIGPIPE" | undefined;
		const cancel = (name: CancellingSignal | "SIGPIPE", reason: Error): void => {
			if (!signal.aborted) {
				cancelledBy = name;
				cancelledExitCode =
					name === "SIGPIPE" ? EXIT_CODE_STDOUT_CLOSED : CANCELLING_SIGNALS[name].exitCode;
			}
			controller.abort(reason);
		};
		const onSignal = (name: CancellingSignal): void => {
			if (!controller.signal.aborted) {
				// Only a real signal opens the relay window: a Ctrl-C right after a closed stdout is not a duplicate.
				interruptedAt = performance.now();
				const { message } = CANCELLING_SIGNALS[name];
				cancel(name, Object.assign(new DOMException(message, "AbortError"), { cause: name }));
				return;
			}
			// `npm run`, `npx`, `bun run`, and pnpm relay the terminal's SIGINT to their child as well
			// (npm/cli#8164), and a forwarded SIGTERM can meet a process-group kill, so one signal
			// arrives twice within a millisecond; a person pressing twice takes far longer.
			if (performance.now() - interruptedAt < RELAYED_SIGNAL_WINDOW_MS) {
				return;
			}
			// An in-process host survives its first real signal, also after a closed stdout cancelled the run.
			if (inProcess && interruptedAt === Number.NEGATIVE_INFINITY) {
				interruptedAt = performance.now();
				return;
			}
			process.removeListener(name, onSignal);
			if (process.listenerCount(name) === 0) {
				process.kill(process.pid, name);
			}
		};
		// An inherited ignore (background job, `nohup`) stays: listening would make the signal fatal again.
		for (const name of CANCELLING_SIGNAL_NAMES) {
			if (!isSignalIgnored(name)) {
				process.on(name, onSignal);
			}
		}

		// The reader of stdout is gone (`cli | head`): cancel the run, as SIGPIPE ends a C program.
		const onStdoutClosed = (error: CaughtError): void => {
			const closed = controller.signal.aborted ? undefined : stdoutClosed(error);
			if (closed) {
				cancel("SIGPIPE", closed);
			}
		};
		const input = inputStream(options?.io?.stdin, signal);
		const output = prepared.createOutput({
			stdin: input.stdin,
			stdout: outputStream(stdoutSink, (chunk) => {
				try {
					stdoutSink.write(chunk);
				} catch (error) {
					onStdoutClosed(error);
					throw error;
				}
			}),
			stderr,
		});
		// The Extensions render a failure when the application has any, else Core's default does.
		const { plan, rootNode } = prepared;
		const renderFailure = (error: CaughtError, context?: () => ExtensionSetupContext) =>
			plan?.renderFailure(plan, error, argv, rootNode, output, signal, context) ??
			renderCoreFailure(error, output);
		let extensionContext: (() => ExtensionSetupContext) | undefined;
		let rendered: { error: CaughtError; exitCode: number } | undefined;
		let exitCode = 0;
		try {
			({ exitCode } = await dispatch(
				{ argv },
				prepared,
				output,
				signal,
				{ onEvent: options?.onEvent },
				options?.provide,
				app,
				(context) => {
					extensionContext = context;
				},
				async (error, context) => {
					// A writer that bypasses `stdout()` (raw bytes to fd 1): cancel before hooks and cleanup run.
					onStdoutClosed(error);
					// Recorded before the hooks run: an `onError` hook that rewrites `exitCode` changes only the output.
					rendered = { error, exitCode: failureExitCode(error, cancelledExitCode) };
					return renderFailure(error, context);
				},
			));
		} catch (error) {
			// A writer that bypasses `stdout()`, such as raw bytes to the process's stdout.
			onStdoutClosed(error);
			// Disposal wraps the failure rendered above as `suppressed` (Object.is: the
			// body may have thrown NaN or any primitive). Render only the cleanup side;
			// onError hooks and the Renderer's `error` already ran and never see it.
			let cleanupFailure: { error: unknown } | undefined;
			try {
				if (
					rendered &&
					!Object.is(error, rendered.error) &&
					isSuppressedError(error) &&
					Object.is(error.suppressed, rendered.error)
				) {
					cleanupFailure = { error: error.error };
				}
			} catch {
				// A throwing getter on an arbitrary thrown value must not replace the failure.
			}
			if (cleanupFailure) {
				renderCleanupFailure(cleanupFailure.error, output, "Cleanup failed");
			}
			// Cancellation keeps its exit code (130, 143 after SIGTERM, 141 after a closed stdout) even when cleanup failed
			// while unwinding it (callers such as shell loops must still see the interrupt).
			exitCode =
				rendered && Object.is(error, rendered.error)
					? rendered.exitCode
					: failureExitCode(error, cancelledExitCode);
			if (!rendered) {
				await renderFailure(error, extensionContext);
			}
		} finally {
			await input.close();
			// After I/O the first immediate can run in the same turn. Keep the listeners through
			// the next poll so a signal queued during synchronous work can reach them.
			// The module's timer, not the global: a test's fake `setImmediate` never fires.
			const { setImmediate } = process.getBuiltinModule("node:timers");
			await new Promise((resolve) => {
				setImmediate(() => setImmediate(resolve));
			});
			for (const name of CANCELLING_SIGNAL_NAMES) {
				process.removeListener(name, onSignal);
			}
		}
		if (cancelledBy === undefined) {
			return exitCode;
		}

		// SIGINT/SIGTERM cancelled the run: the process ends by that signal whether the action threw,
		// failed, or ignored the abort and completed, so supervisors never read success and shells
		// see WIFSIGNALED (bash stops a loop only for a child killed by SIGINT). The re-raise waits
		// for the event loop to drain, so `execute()` still resolves 130/143 to the caller. The exit
		// code stays as the fallback when the re-raise can't kill: another listener owns the signal,
		// or Windows, where `process.kill` on self is a forced kill without the 128+n status.
		if (cancelledBy !== "SIGPIPE" && !inProcess && process.platform !== "win32") {
			pendingSignalExit = { name: cancelledBy, exitCode: cancelledExitCode };
			process.once("beforeExit", exitBySignal);
		}
		return cancelledExitCode;
	};

	// Prompts, spinners and `runSteps()` cancel with the invocation unless given their own signal.
	const code = await (inProcess
		? withAmbientTerminalIO({ stdout: outputStream(stdoutSink), stderr }, invoke, signal)
		: withProcessTerminalSignal(signal, invoke));
	// The one write: hooks and the action cannot change the status by assigning `process.exitCode`.
	process.exitCode = code;
	return code;
}
