import { stringWidth } from "@crustjs/format";
import { getTerminalIO, getTerminalSignal, isCI, isTerminal } from "@crustjs/utils/terminal";
import type { TerminalIO, TerminalInput, TerminalOutput } from "@crustjs/utils/terminal";

import { defaultThemeFor } from "./theme.ts";
import type { PartialPromptTheme, PromptTheme } from "./types.ts";

export type { TerminalInput, TerminalIO, TerminalOutput } from "@crustjs/utils/terminal";
export { withTerminalIO } from "@crustjs/utils/terminal";

/** Streams a prompt draws on, and the signal that cancels it. */
export type PromptIO = {
	readonly input: TerminalInput;
	readonly output: TerminalOutput;
} & Pick<TerminalIO, "signal" | "interactive">;

/**
 * Resolve explicit, ambient, then process-global streams; the signal resolves from explicit IO,
 * then the ambient scope or running Crust invocation.
 */
export function resolvePromptIO(io?: TerminalIO): PromptIO {
	const ambient = getTerminalIO();
	return {
		input: io?.input ?? ambient?.input ?? process.stdin,
		output: io?.output ?? ambient?.output ?? process.stderr,
		signal: io?.signal ?? getTerminalSignal(),
		interactive: ambient?.interactive ?? io?.interactive,
	};
}

/**
 * Structured keypress event parsed from raw terminal input.
 */
export interface KeypressEvent {
	/** The character string for printable keys, or empty string for special keys */
	readonly char: string;
	/** Key name (e.g., "return", "backspace", "up", "down", "left", "right", "tab") */
	readonly name: string;
	readonly ctrl: boolean;
	readonly meta: boolean;
	readonly shift: boolean;
}

/**
 * Symbol used internally to discriminate submit results from state updates.
 * Using a symbol prevents collisions with user-defined state types.
 */
const SUBMIT: unique symbol = Symbol("submit");

/**
 * A submit action wrapping the final value.
 */
export interface SubmitResult<T> {
	readonly [SUBMIT]: T;
}

/**
 * Create a submit result to resolve the prompt with the given value.
 *
 * @returns A submit action object
 */
export function submit<T>(value: T): SubmitResult<T> {
	return { [SUBMIT]: value };
}

/**
 * Result of a keypress handler.
 * - Return updated state to continue the prompt
 * - Return `submit(value)` to resolve the prompt with a value
 */
export type HandleKeyResult<S, T> = S | SubmitResult<T>;

/**
 * Configuration for `runPrompt` — each prompt provides these functions
 * to define its behavior.
 */
export interface PromptConfig<S, T> {
	/** Render the current state to a string (may contain newlines) */
	readonly render: (state: S, theme: PromptTheme) => string;
	/** Handle a keypress event — return new state or `submit(value)` to resolve */
	readonly handleKey: (
		key: KeypressEvent,
		state: S,
	) => HandleKeyResult<S, T> | Promise<HandleKeyResult<S, T>>;
	/** Initial state for the prompt */
	readonly initialState: S;
	/** Optional partial theme; merged onto `defaultTheme` styles detected from the output stream. */
	readonly theme?: PartialPromptTheme | undefined;
	/**
	 * Optional: render the final submitted state.
	 * Called after submit with the final state and submitted value.
	 * If not provided, the last render output is left on screen.
	 */
	readonly renderSubmitted?: ((state: S, value: T, theme: PromptTheme) => string) | undefined;
	/**
	 * Optional: render the cancelled state, after Ctrl+C, Ctrl+D, or an aborted `signal`.
	 * If not provided, the last render output is left on screen.
	 */
	readonly renderCancelled?: ((state: S, theme: PromptTheme) => string) | undefined;
}

/** Tracks active prompts so a stream can only drive one prompt at a time. */
const activeInputs = new WeakSet<TerminalInput>();
/** Tracks active outputs — concurrent frames on one stream would erase each other. */
const activeOutputs = new WeakSet<TerminalOutput>();

type RawKey = [ch: string | undefined, key: KeyInfo | undefined];
type KeyInfo = { name?: string; ctrl?: boolean; meta?: boolean; shift?: boolean };
/**
 * Keys decoded after a prompt submitted, such as the rest of a pasted `one⏎two⏎`, kept for
 * the next prompt on the same input: the decoder emits a whole chunk before any is handled.
 */
const typedAhead = new WeakMap<TerminalInput, Array<RawKey>>();

const ESC = "\u001B[";
const HIDE_CURSOR = `${ESC}?25l`;
const SHOW_CURSOR = `${ESC}?25h`;

let graphemes: Intl.Segmenter | undefined;

const cancelled = () => new DOMException("Prompt was cancelled.", "AbortError");

/** Run every step even when an earlier one throws, then throw the first failure. */
function runEach(steps: Array<() => void>): void {
	let failure: { error: unknown } | undefined;
	for (const step of steps) {
		try {
			step();
		} catch (error) {
			failure ??= { error };
		}
	}
	if (failure) {
		throw failure.error;
	}
}

/** A terminal stream, which emits `"resize"` when `columns` changes, so a live frame can redraw at the new width. */
interface ResizableOutput extends TerminalOutput {
	on(event: "resize", listener: () => void): void;
	removeListener(event: "resize", listener: () => void): void;
}

/** Only a terminal stream emits "resize"; an injected output may be a plain writer. */
function isResizable(output: TerminalOutput): output is ResizableOutput {
	return (
		"on" in output &&
		typeof output.on === "function" &&
		"removeListener" in output &&
		typeof output.removeListener === "function"
	);
}

/**
 * Count the number of physical terminal lines a string occupies,
 * accounting for line wrapping based on terminal column width.
 *
 * Each logical line (split by `\n`) may wrap across multiple physical
 * lines when its visible width exceeds the terminal columns.
 *
 * @returns Number of physical lines the content occupies
 */
function physicalLineCount(content: string, columns: number): number {
	let count = 0;
	for (const line of content.split("\n")) {
		count++;
		// `stringWidth` decides what an escape sequence is; a line that fits needs no walk.
		if (stringWidth(line) <= columns) {
			continue;
		}
		let column = 0;
		// Where the current row's text starts: measuring from there keeps a long line linear.
		let start = 0;
		graphemes ??= new Intl.Segmenter();
		for (const { segment, index } of graphemes.segment(line)) {
			// The growth of the row's measured width, so the bytes of an escape sequence add nothing.
			const width = stringWidth(line.slice(start, index + segment.length)) - column;
			// A wide character that does not fit in the last column starts the next row.
			if (column > 0 && column + width > columns) {
				count++;
				column = 0;
				start = index;
			}
			column += width;
		}
	}
	return count;
}

/**
 * Error thrown when a prompt requires an interactive TTY but none is available.
 */
export class NonInteractiveError extends Error {
	/** Printed by `json()` and MCP, so an agent can tell this failure from others without reading the message. */
	readonly code = "NON_INTERACTIVE";

	constructor(message?: string) {
		super(message ?? "Prompts require an interactive terminal (TTY).");
		this.name = "NonInteractiveError";
	}
}

/**
 * Whether a prompt can ask here: no scope denies interaction and the resolved input and output (explicit `io`, the ambient
 * {@link withTerminalIO} scope, then `process.stdin` and `process.stderr`) are both TTYs, and
 * `CI` is not set unless the input was injected. When `false`, a prompt without an
 * `initial` answer rejects with {@link NonInteractiveError}, even with a `default`.
 */
export function canPrompt(io?: TerminalIO): boolean {
	const ambient = getTerminalIO();
	if (ambient?.interactive === false || io?.interactive === false) {
		return false;
	}
	const input = io?.input ?? ambient?.input;
	const output = io?.output ?? ambient?.output;
	// The process's own streams answer from their descriptors, so a pipe never creates them.
	if (!((input ? input.isTTY : isTerminal(0)) && (output ? output.isTTY : isTerminal(2)))) {
		return false;
	}
	// A worker thread shares the terminal's descriptors, but its own stdin and stderr, which the
	// prompt would use, are not terminals. A prompt that runs creates these streams anyway.
	// oxlint-disable-next-line crust/no-process-is-tty -- read only once the descriptors are terminals.
	if (!((input || process.stdin.isTTY) && (output || process.stderr.isTTY))) {
		return false;
	}
	// CI guards against a pseudo-terminal nobody answers; an injected input (such as
	// `runInteractive()`'s fake terminal) is answered by whoever injected it.
	return !isCI() || (input !== undefined && input !== process.stdin);
}

/**
 * Check if a handleKey result is a submit action.
 */
function isSubmit<S, T>(result: HandleKeyResult<S, T>): result is SubmitResult<T> {
	return typeof result === "object" && result !== null && SUBMIT in result;
}

/**
 * Resolve IO per field: explicit, ambient, then process stdin/stderr.
 * Restore the terminal before rejecting with the abort reason, input error or an
 * AbortError on EOF, Ctrl+C or Ctrl+D. A cleanup failure suppresses the original error.
 */
export function runPrompt<S, T>(config: PromptConfig<S, T>, io?: TerminalIO): Promise<T> {
	const { render, handleKey, initialState, renderSubmitted, renderCancelled } = config;
	const resolved = resolvePromptIO(io);
	const { input: stdin, output, signal } = resolved;
	const theme = { ...defaultThemeFor(output), ...config.theme };

	return new Promise<T>((resolve, reject) => {
		if (signal?.aborted) {
			typedAhead.delete(stdin);
			reject(signal.reason);
			return;
		}
		// Guard against concurrent prompts sharing an input or output stream.
		if (activeInputs.has(stdin) || activeOutputs.has(output)) {
			reject(
				new Error(
					"Cannot run multiple prompts concurrently on the same input or output stream. Await each prompt before starting the next.",
				),
			);
			return;
		}

		if (!canPrompt(resolved)) {
			throw new NonInteractiveError();
		}
		activeInputs.add(stdin);
		activeOutputs.add(output);
		// Claim the previous paste before setup can fail or abort. Only a submit passes keys on.
		const ahead = typedAhead.get(stdin) ?? [];
		typedAhead.delete(stdin);

		let state = initialState;
		let prevContent = "";
		let prevLineCount = 0;
		let isCleanedUp = false;
		let rawModeEnabled = false;

		function cleanup(): void {
			if (isCleanedUp) {
				return;
			}
			isCleanedUp = true;
			process.removeListener("exit", cleanup);
			signal?.removeEventListener("abort", onAbort);
			resizable?.removeListener("resize", onResize);
			activeInputs.delete(stdin);
			activeOutputs.delete(output);

			stdin.removeListener("keypress", onKeypress);
			stdin.removeListener("end", onInputEnd);
			stdin.removeListener("close", onInputClose);
			stdin.removeListener("error", cancel);

			runEach([
				() => rawModeEnabled && stdin.setRawMode?.(false),
				() => stdin.pause(),
				() => output.write(SHOW_CURSOR),
			]);
		}

		// A restoration failure keeps the error that ended the prompt as its `suppressed` side.
		function fail(error: unknown): void {
			try {
				cleanup();
			} catch (cleanupError) {
				reject(new SuppressedError(cleanupError, error, "Restoring the terminal failed."));
				return;
			}
			reject(error);
		}

		function renderFrame(content: string): void {
			const columns = output.columns || 80;

			if (prevLineCount > 0) {
				// Column 1, up to the frame's first row, then clear to the end of the screen.
				output.write(`${ESC}1G`);
				if (prevLineCount > 1) {
					output.write(`${ESC}${prevLineCount - 1}A`);
				}
				output.write(`${ESC}0J`);
			}

			output.write(content);

			// Track physical line count (accounting for wrapping) for next erase
			prevContent = content;
			prevLineCount = physicalLineCount(content, columns);
		}

		// The terminal rewraps the frame at the new width, so the next erase must count rows at it.
		const resizable = isResizable(output) ? output : undefined;
		function onResize(): void {
			prevLineCount = physicalLineCount(prevContent, output.columns || 80);
			scheduleRender();
		}

		// Serialize pasted keystrokes so asynchronous handlers cannot race.
		let processing: Promise<unknown> = Promise.resolve();

		// Debounce rendering: when multiple keypresses arrive in the same
		// event-loop tick (e.g., pasting text), we defer rendering with
		// setTimeout(0) so only a single render fires after all state
		// updates are applied.  Normal single keystrokes are unaffected —
		// they still produce one render with no perceptible delay.
		let renderPending: ReturnType<typeof setTimeout> | null = null;

		function scheduleRender(): void {
			if (renderPending !== null) {
				return;
			}
			renderPending = setTimeout(() => {
				renderPending = null;
				if (isCleanedUp) {
					return;
				}
				// The keypress handler's try/catch has already returned by the time
				// this timer fires, so a throwing render must be caught here or it
				// escapes as an uncaught exception with the prompt still pending.
				try {
					renderFrame(render(state, theme));
				} catch (error) {
					fail(error);
				}
			}, 0);
		}

		function flushRender(): void {
			if (renderPending !== null) {
				clearTimeout(renderPending);
				renderPending = null;
			}
		}

		// The first drawing or restoration failure keeps `reason` as its `suppressed` side, as Core
		// reads it to exit as cancelled.
		function cancel(reason: unknown): void {
			flushRender();
			try {
				runEach([
					() => renderCancelled && renderFrame(renderCancelled(state, theme)),
					() => output.write("\n"),
					cleanup,
				]);
			} catch (error) {
				reject(
					new SuppressedError(
						error,
						reason,
						"Drawing the cancelled prompt or restoring the terminal failed.",
					),
				);
				return;
			}
			reject(reason);
		}

		// The process may end by the signal right after, skipping "exit" listeners.
		function onAbort(): void {
			cancel(signal?.reason);
		}

		// No more keys will come: cancel as Ctrl+D would, after the keys already decoded, so a Return
		// in the input's final chunk still submits.
		function onInputEnd(): void {
			processing = processing.then(() => !isCleanedUp && cancel(cancelled()));
		}

		// A close before the end, such as `destroy()`, which emits only "close": no key handler still
		// running may answer, so cancel at once, as on an "error".
		function onInputClose(): void {
			if (!stdin.readableEnded) {
				cancel(stdin.errored ?? cancelled());
			}
		}

		// Decoded but not yet handled, in order; what is left at submit goes to `typedAhead`.
		const unhandled: Array<RawKey> = [];
		// A handleKey call is in flight; Ctrl+C or Ctrl+D must not wait behind it.
		let handling = false;

		function onKeypress(ch: string | undefined, key?: KeyInfo): void {
			if (isCleanedUp) {
				return;
			}
			// Ctrl+C or Ctrl+D (end of input) → reject with a standard AbortError
			const isCancelKey = key?.ctrl === true && (key.name === "c" || key.name === "d");
			// Keys typed ahead of it in the same chunk run first, so a submit there hands it to the next prompt.
			if (isCancelKey && (unhandled.length === 0 || handling)) {
				cancel(cancelled());
				return;
			}
			unhandled.push([ch, key]);
			// A handler still running after this tick waits on something; cancel as a later Ctrl+C would.
			if (isCancelKey) {
				setTimeout(() => !isCleanedUp && handling && cancel(cancelled()), 0);
			}

			const event: KeypressEvent = {
				char: ch ?? "",
				// Ctrl+J (LF) arrives as "enter"; treat it as Return so it submits instead of inserting a newline.
				name: key?.name === "enter" ? "return" : (key?.name ?? ""),
				ctrl: key?.ctrl ?? false,
				meta: key?.meta ?? false,
				shift: key?.shift ?? false,
			};

			// Chain onto the processing queue so each keypress waits for
			// the previous one to finish before reading state
			processing = processing.then(() => processKeypress(event, isCancelKey));
		}

		async function processKeypress(event: KeypressEvent, isCancelKey: boolean): Promise<void> {
			unhandled.shift();
			if (isCleanedUp) {
				return;
			}
			if (isCancelKey) {
				cancel(cancelled());
				return;
			}

			try {
				handling = true;
				const result = await handleKey(event, state);
				handling = false;
				// A render failure or cancellation may have released these streams while awaiting.
				if (isCleanedUp) {
					return;
				}

				if (isSubmit(result)) {
					// Submit must render immediately — cancel any pending render
					flushRender();
					const value = result[SUBMIT];
					if (renderSubmitted) {
						renderFrame(renderSubmitted(state, value, theme));
					}
					// Write newline to move past the prompt
					output.write("\n");
					cleanup();
					if (unhandled.length > 0) {
						typedAhead.set(stdin, unhandled.splice(0));
					}
					resolve(value);
				} else {
					state = result;
					scheduleRender();
				}
			} catch (error) {
				flushRender();
				fail(error);
			}
		}

		try {
			process.getBuiltinModule("node:readline").emitKeypressEvents(stdin);
			if (stdin.setRawMode) {
				stdin.setRawMode(true);
				rawModeEnabled = true;
			}
			stdin.resume();
			output.write(HIDE_CURSOR);
			// `process.exit()` skips submit/cancel; "exit" listeners run synchronously, so restore here.
			process.once("exit", cleanup);

			renderFrame(render(state, theme));

			stdin.on("keypress", onKeypress);
			stdin.once("end", onInputEnd).once("close", onInputClose).once("error", cancel);
			resizable?.on("resize", onResize);
			// Setup and the first render can abort before we subscribe.
			if (signal?.aborted) {
				onAbort();
				return;
			}
			signal?.addEventListener("abort", onAbort, { once: true });

			for (const [ch, key] of ahead) {
				onKeypress(ch, key);
			}
			// An input that already ended or closed emits neither event again; one still being
			// destroyed (`destroyed` but not `closed`) has its error and "close" yet to come.
			if (stdin.readableEnded) {
				onInputEnd();
			} else if (stdin.closed) {
				onInputClose();
			}
		} catch (error) {
			fail(error);
		}
	});
}
