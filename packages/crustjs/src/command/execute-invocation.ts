import { isSignalIgnored } from "@crustjs/utils/signals";
import {
	withAmbientTerminalIO,
	withProcessTerminalSignal,
	withTerminalIO,
} from "@crustjs/utils/terminal";

import type { ExecuteOptions } from "../types.ts";
import type { CrustCommandContext } from "./crust.ts";
import { dispatch } from "./dispatch.ts";
import type { HookContexts } from "./dispatch.ts";
import type { ArgvInput } from "./dispatch.ts";
import {
	EXIT_CODE_CANCELLED,
	cancellationOf,
	failureStatus,
	isSuppressedError,
} from "./failure-status.ts";
import type { FailureStatus } from "./failure-status.ts";
import { describeFailure, renderCleanupFailure, renderCoreFailure } from "./failure.ts";
import { applications, applicationOf, prepareInvocation, SNAPSHOT_PATH_ENV } from "./invocation.ts";
import type { PreparedInvocation, RootBuilder } from "./invocation.ts";
import { processOutput, outputStream, inputStream } from "./io.ts";
import type { InvocationOutput } from "./io.ts";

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

let entryClaimed = false;

/** The validated package bin that owns this action's build artifacts, never a different app of the same name. */
export function builtEntryName(context: CrustCommandContext): string | undefined {
	return typeof __CRUST_ENTRY__ === "undefined" ? undefined : applications.get(context)?.builtEntry;
}

/**
 * Run the CLI with `process.argv` or the supplied arguments. Renders failures,
 * sets `process.exitCode` and resolves to that code. See {@link ExecuteOptions} for
 * signal handling, including when the process re-raises a signal after cleanup.
 */
export async function execute(app: RootBuilder, options?: ExecuteOptions): Promise<number> {
	const source = applicationOf(app);
	const { definition } = source;
	// Dispatch and onError must see the same argv across awaits.
	const argv = options?.argv ? [...options.argv] : process.argv.slice(2);
	const stdoutSink = options?.io?.stdout ?? processOutput(1);
	const stderr = outputStream(options?.io?.stderr ?? processOutput(2));
	const controller = new AbortController();
	const signal = options?.signal
		? AbortSignal.any([options.signal, controller.signal])
		: controller.signal;
	// Inline the check so esbuild can drop the snapshot import in built CLIs.
	if (typeof __CRUST_BUILT__ === "undefined") {
		const snapshotPath = process.env[SNAPSHOT_PATH_ENV];
		if (snapshotPath) {
			try {
				const { writeSnapshotProtocol } = await import("./snapshot-protocol.ts");
				await writeSnapshotProtocol(definition, snapshotPath);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				stderr(message);
				return process.exit(1);
			}
			return process.exit(0);
		}
	} else if (typeof __CRUST_ENTRY__ !== "undefined" && !entryClaimed) {
		// Mark the existing private record, not the builder: a nested app can reuse its name.
		entryClaimed = true;
		if (definition.name === __CRUST_ENTRY__) {
			source.builtEntry = __CRUST_ENTRY__;
		}
	}

	// Injected `io` marks an in-process host (tests, `crustjs/testing`): it must survive a
	// cancelling signal, so it gets only the exit code.
	const inProcess = hasInjectedIO(options?.io);
	// The latest execute() decides how the process ends.
	pendingSignalExit = undefined;
	process.removeListener("beforeExit", exitBySignal);
	let activeOutput: InvocationOutput | undefined;
	const invoke = async (): Promise<number> => {
		let prepared: PreparedInvocation;
		try {
			prepared = prepareInvocation(source);
		} catch (error) {
			// Extension-application failures render directly: hooks belong to
			// Extensions that just failed to apply.
			const failure = failureStatus(error);
			for (const member of failure.cancellation?.cleanupFailures ?? [error]) {
				stderr(describeFailure(member));
			}
			return failure.exitCode;
		}

		if (!prepared.plan?.renderer) {
			return runPrepared(prepared);
		}
		return withTerminalIO(
			{
				// Setup can pull Contexts before the renderer sees the final bound flags.
				get interactive() {
					return activeOutput?.renderer ? activeOutput.renderer.interactive : false;
				},
			},
			() => runPrepared(prepared),
		);
	};

	const runPrepared = async (prepared: PreparedInvocation): Promise<number> => {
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
		const onStdoutClosed = (reason: Error | undefined): void => {
			try {
				if (controller.signal.aborted || reason?.cause !== "SIGPIPE") {
					return;
				}
			} catch {
				// The thrown value's cause may be a getter.
				return;
			}
			cancel("SIGPIPE", reason);
		};
		const input = inputStream(options?.io?.stdin, signal);
		const output = prepared.createOutput({
			stdin: input.stdin,
			stdout: outputStream(stdoutSink, (chunk) => {
				try {
					stdoutSink.write(chunk);
				} catch (error) {
					onStdoutClosed(cancellationOf(error)?.reason);
					throw error;
				}
			}),
			stderr,
		});
		activeOutput = output;
		const { rootNode } = prepared;
		const invocation: ArgvInput = { argv };
		const renderFailure = (
			failure: FailureStatus,
			context: HookContexts | undefined,
			label: string,
		) => {
			const route = invocation.failedRoute;
			const plan = context?.plan ?? route?.command.plan ?? prepared.plan;
			return plan && !failure.cancellation
				? plan.renderFailure(plan, failure.error, argv, rootNode, output, signal, context, route)
				: renderCoreFailure(failure, output, label);
		};
		let extensionContext: HookContexts | undefined;
		let rendered: FailureStatus | undefined;
		let exitCode = 0;
		try {
			({ exitCode } = await dispatch(
				invocation,
				prepared,
				output,
				signal,
				{ onEvent: options?.onEvent },
				options?.provide,
				source,
				(context) => {
					extensionContext = context;
				},
				async (error, context) => {
					rendered = failureStatus(error);
					// A writer that bypasses `stdout()` (raw bytes to fd 1): cancel before hooks and cleanup run.
					onStdoutClosed(rendered.cancellation?.reason);
					return renderFailure(rendered, context, "Error");
				},
			));
		} catch (error) {
			const failure = failureStatus(error, rendered);
			if (failure !== rendered) {
				onStdoutClosed(failure.cancellation?.reason);
			}
			// Disposal wraps the original failure as `suppressed`. Report only the cleanup side.
			let cleanupFailure: { error: unknown } | undefined;
			try {
				if (
					rendered &&
					failure !== rendered &&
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
			// A process signal or closed stdout takes precedence below, even if the action ignored it.
			exitCode = failure.exitCode;
			if (!rendered) {
				await renderFailure(failure, extensionContext, "Cleanup failed");
			}
		} finally {
			try {
				await input.close();
			} catch (error) {
				exitCode ||= 1;
				renderCleanupFailure(error, output, "Cleanup failed");
			}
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
