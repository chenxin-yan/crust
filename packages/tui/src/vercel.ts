import type { AppOptions } from "tui";

import { NonInteractiveError, requireTerminal } from "./terminal.ts";

export { NonInteractiveError };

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
	// In plain mode tui only prints a full-screen app's last frame, after it stops.
	if (options.rows === undefined && process.env.TERM?.toLowerCase() === "dumb") {
		throw new NonInteractiveError("Full-screen TUI requires a terminal other than TERM=dumb.");
	}
	const { matchesShortcut, runApp } = await import("tui");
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
	signal?.throwIfAborted();
	if (stopping) {
		return;
	}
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
		onFocusChange(focused) {
			if (stopping) {
				return;
			}
			try {
				options.onFocusChange?.(focused);
			} catch (error) {
				fail(error);
			}
		},
		keys(key, frame) {
			if (stopping) {
				return true;
			}
			try {
				if (keys?.(key, frame)) {
					return true;
				}
				// tui handles the interrupt synchronously but keeps routing the input batch.
				if (matchesShortcut(key, "ctrl+c")) {
					stopping = true;
				}
				return false;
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
