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
	const { definePrimitive, matchesShortcut, releasePointer, runApp } = await import("tui");
	signal?.throwIfAborted();

	// runApp draws before returning its handle, and stop draws a final frame.
	// Never stop recursively from a view or run a failed callback again.
	let close: (() => void) | undefined;
	let state: "running" | "stopping" | "closed" = "running";
	let interrupted = false;
	let failure: { error: unknown } | undefined;
	function stop() {
		if (state === "running") {
			state = "stopping";
			queueMicrotask(() => {
				close?.();
				state = "closed";
			});
		}
	}
	function fail(error: unknown) {
		failure = { error };
		stop();
	}

	const { view, keys } = mount({ stop });
	signal?.throwIfAborted();
	if (state !== "running") {
		return;
	}
	// Skipping a draw unmounts controls, losing focus and uncontrolled values. A
	// non-modal layer takes the rest of the batch without drawing or moving focus.
	const shield = definePrimitive({
		name: "crust-stopping",
		state: () => null,
		api: () => null,
		slots: (slot, Root) => ({
			Root,
			Cover: slot("cover", {
				trap: {
					modal: false,
					keysFirst: () => true,
					// A modal skips non-modal mouse regions. The top layer gets
					// outside presses first, so treat every press as outside.
					contains: () => false,
					outsidePress: () => true,
				},
				mouse: () => true,
			}),
		}),
	});
	const app = runApp({
		...options,
		// Explicit streams let tui detach data and resize listeners on stop.
		input: options.input ?? process.stdin,
		output: options.output ?? process.stdout,
		view(frame) {
			if (state === "closed") {
				return;
			}
			if (!failure) {
				try {
					view(frame);
				} catch (error) {
					fail(error);
				}
			}
			if (state === "stopping") {
				releasePointer(frame);
				shield.Root(frame, {}, (root) => shield.Cover(root, frame.rect));
			}
		},
		onFocusChange(focused) {
			if (state !== "running") {
				return;
			}
			try {
				options.onFocusChange?.(focused);
			} catch (error) {
				fail(error);
			}
		},
		keys(key, frame) {
			if (state !== "running") {
				return true;
			}
			try {
				if (keys?.(key, frame)) {
					return true;
				}
				if (!matchesShortcut(key, "ctrl+c")) {
					return false;
				}
				// tui's default interrupt restores the terminal mid-batch, before
				// dispatching any remaining clicks. Handle the shortcut here instead.
				interrupted = true;
				stop();
				return true;
			} catch (error) {
				fail(error);
				return true;
			}
		},
	});
	// A modal can bypass the app's keys handler. Await tui's own interrupt in that case.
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
		if (interrupted || code === 130) {
			process.exitCode = 130;
			throw Object.assign(new Error("TUI cancelled"), { name: "AbortError" });
		}
	} finally {
		close = undefined;
		state = "closed";
		signal?.removeEventListener("abort", stop);
	}
}
