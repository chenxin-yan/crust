import type { AppOptions } from "tui";

import { requireTerminal } from "./terminal.ts";

export { NonInteractiveError } from "./terminal.ts";

/** Configure Vercel TUI's app. Call `stop()` to finish without exiting the process. */
export type TuiMount = (app: { stop: () => void }) => Pick<AppOptions, "view" | "keys">;

/** Vercel TUI options for a terminal app, plus the signal that cancels it. */
export interface RunTuiConfig extends Omit<AppOptions, "view" | "keys" | "agent"> {
	agent?: never;
	signal?: AbortSignal | undefined;
}

/**
 * Run a Vercel TUI app until it stops and returns the terminal. An unhandled Ctrl+C
 * rejects with AbortError; aborting the signal rejects with its reason.
 */
export async function runTui(mount: TuiMount, config: RunTuiConfig = {}): Promise<void> {
	const { signal, ...options } = config;
	requireTerminal(options.input, options.output);
	signal?.throwIfAborted();
	const { runApp } = await import("tui");
	signal?.throwIfAborted();

	// runApp draws before returning its handle, and stop draws a final frame.
	// Never stop recursively from a view or run a failed callback again.
	let close: (() => void) | undefined;
	let stopping = false;
	let failure: { error: unknown } | undefined;
	function stop() {
		if (!stopping) {
			stopping = true;
			queueMicrotask(() => close?.());
		}
	}
	function fail(error: unknown) {
		failure = { error };
		stop();
	}

	const { view, keys } = mount({ stop });
	if (stopping) {
		return;
	}
	signal?.throwIfAborted();
	const app = runApp({
		...options,
		// Explicit streams let tui detach data and resize listeners on stop.
		input: options.input ?? process.stdin,
		output: options.output ?? process.stdout,
		view(frame) {
			if (!failure) {
				try {
					view(frame);
				} catch (error) {
					fail(error);
				}
			}
		},
		keys(key, frame) {
			if (stopping) {
				return true;
			}
			try {
				return keys?.(key, frame) ?? false;
			} catch (error) {
				fail(error);
				return true;
			}
		},
	});
	// Calling done() takes ownership of Ctrl+C before any input is processed.
	close = app.stop;
	const done = app.done();
	if (signal?.aborted) {
		stop();
	} else {
		signal?.addEventListener("abort", stop, { once: true });
	}
	try {
		const code = await done;
		if (failure) {
			throw failure.error;
		}
		signal?.throwIfAborted();
		if (code === 130) {
			throw Object.assign(new Error("TUI cancelled"), { name: "AbortError" });
		}
	} finally {
		close = undefined;
		stopping = true;
		signal?.removeEventListener("abort", stop);
	}
}
