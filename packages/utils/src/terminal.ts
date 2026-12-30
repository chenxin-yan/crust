import type { AsyncLocalStorage } from "node:async_hooks";
import type fs from "node:fs";
import type { Readable } from "node:stream";

import { isErrnoException } from "./error.ts";

/** A readable stream available to terminal libraries. */
export type TerminalInput = Readable & {
	readonly isTTY?: boolean | undefined;
	readonly isRaw?: boolean | undefined;
	setRawMode?: ((mode: boolean) => void) | undefined;
};

/** A writable-compatible output available to terminal libraries. */
export interface TerminalOutput {
	readonly isTTY?: boolean | undefined;
	readonly columns?: number | undefined;
	write(text: string): void;
}

/** Input and output streams available to terminal libraries. */
export interface TerminalIO {
	/** Deny prompts in this scope, even with explicitly supplied terminal streams. */
	readonly interactive?: false | undefined;
	readonly input?: TerminalInput | undefined;
	readonly output?: TerminalOutput | undefined;
	/** Cancels terminal interactions (prompts, spinners, child processes) when aborted. */
	readonly signal?: AbortSignal | undefined;
}

/** Inputs with an unfinished `readInput`, which pauses between chunks and so escapes the flowing check. */
const reading = new WeakSet<TerminalInput>();

/**
 * The chunks `input` delivers from now until it ends. Read asynchronously: a synchronous read
 * would block the event loop, so Ctrl-C could not cancel a read waiting on an open pipe or
 * terminal. Throws `signal.reason` once `signal` aborts. Input an earlier consumer already read
 * to its end yields nothing, since its `end` event cannot fire again. Throws when `input` is
 * destroyed during the read before it ends, as Node's own iteration does. Throws while another
 * reader consumes `input`: a flowing stream with a `data` listener, such as an MCP stdio
 * transport whose protocol frames arrive there (reading would steal them, and the read would
 * end only when that reader's peer hangs up), or an unfinished earlier `readInput` of `input`
 * (the two would split the chunks). Pauses `input` between chunks and once done, so a slow
 * consumer holds back the writer and a stopped read no longer keeps the process alive.
 */
export async function* readInput(
	input: TerminalInput,
	signal: AbortSignal,
): AsyncGenerator<Uint8Array, void, undefined> {
	signal.throwIfAborted();
	// Before the end check: the outer read may have taken the last chunk, and the stream ended.
	if (reading.has(input)) {
		throw new Error("stdin is in use by another reader");
	}
	if (input.readableEnded || input.destroyed) {
		return;
	}
	if (input.readableFlowing === true && input.listenerCount("data") > 0) {
		throw new Error("stdin is in use by another reader");
	}
	const chunks: Array<Uint8Array> = [];
	let ended = false;
	let failure: { error: unknown } | undefined;
	let wake: (() => void) | undefined;
	const notify = () => wake?.();
	// Strings arrive when something already called `setEncoding()`.
	const onData = (chunk: Uint8Array | string) => {
		chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
		input.pause();
		notify();
	};
	const onEnd = () => {
		ended = true;
		notify();
	};
	const onError = (error: unknown) => {
		failure = { error };
		notify();
	};
	// `destroy()` without an error emits neither `end` nor `error`.
	const onClose = () => {
		if (!ended) {
			failure ??= { error: new Error("stdin closed before it ended") };
		}
		notify();
	};
	input.on("data", onData).once("end", onEnd).once("error", onError).once("close", onClose);
	signal.addEventListener("abort", notify);
	reading.add(input);
	try {
		for (;;) {
			signal.throwIfAborted();
			if (failure) {
				throw failure.error;
			}
			const chunk = chunks.shift();
			if (chunk !== undefined) {
				yield chunk;
				continue;
			}
			if (ended) {
				return;
			}
			const arrived = new Promise<void>((resolve) => {
				wake = resolve;
			});
			// A `data` listener does not restart a stream an earlier consumer paused.
			input.resume();
			await arrived;
		}
	} finally {
		signal.removeEventListener("abort", notify);
		reading.delete(input);
		input.off("data", onData).off("end", onEnd).off("error", onError).off("close", onClose);
		// Node's `process.stdin` stops its handle on a `pause` event, which an already-paused stream
		// does not emit; after a pause inside `onData` the handle may still be reading.
		input.resume();
		input.pause();
	}
}

/** `CI` counts as set unless it is unset, empty, `0`, or `false` in any letter case. */
export function isCI(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
	const ci = env.CI;
	return !!ci && ci !== "0" && ci.toLowerCase() !== "false";
}

/**
 * Whether `fd` is a terminal, without creating `process.stdin`, `process.stdout` or `process.stderr`.
 */
export function isTerminal(fd: 0 | 1 | 2): boolean {
	return mayBeTerminal(fd) && process.getBuiltinModule("node:tty").isatty(fd);
}

/**
 * False when one `fstat` proves `fd` is no terminal: `node:tty` loads `node:net` (Bun 1.4: about
 * 38 M instructions, Node 24: 11 M), which a pipe, a file or Linux's `/dev/null` (major 1) never
 * needs. Anything else, a failed `fstat` included, is left for `isatty` to answer.
 */
function mayBeTerminal(fd: 0 | 1 | 2): boolean {
	if (process.platform === "win32") {
		return true;
	}
	try {
		const stats = process.getBuiltinModule("node:fs").fstatSync(fd);
		// Linux encodes major 1 with a minor below 256 as 0x100–0x1ff: /dev/null, /dev/zero, /dev/full.
		return (
			stats.isCharacterDevice() &&
			!(process.platform === "linux" && Math.floor(stats.rdev / 256) === 1)
		);
	} catch {
		return true;
	}
}

const ignoreStreamError = () => {};

/**
 * Write to a process stream with `console.log`'s error tolerance: a downstream that closed
 * early (`cli | head`) surfaces as EPIPE, synchronously or as a later `error` event, and must
 * not crash the CLI. Mirrors Node's Console (`ignoreErrors: true`): a noop listener absorbs
 * the event when nobody else listens.
 */
function writeStream(stream: NodeJS.WriteStream, text: string | Uint8Array): void {
	const absorb = () => {
		if (stream.listenerCount("error") === 0) {
			stream.once("error", ignoreStreamError);
		}
	};
	try {
		absorb();
		stream.write(text, (error) => {
			if (error) {
				absorb();
			}
		});
	} catch {
		// Synchronous write failure on an already-destroyed stream.
	} finally {
		// Async failures install their own one-shot listener in the write callback.
		stream.removeListener("error", ignoreStreamError);
	}
}

let outputFs: typeof fs | undefined;
let retryPause: Int32Array | undefined;

/**
 * Returning only once every byte is written keeps output intact through an immediate
 * `process.exit()`. `EAGAIN` means a non-blocking pipe is full (Bun makes fd 1 non-blocking
 * once anything touches `process.stdout`): sleep 1 ms and retry rather than drop or reorder.
 * A failed write to stderr is dropped: there is nowhere left to report it. A failed write to
 * stdout throws: a closed reader (`EPIPE` from `cli | head`) as a cancellation, an `AbortError`
 * whose `cause` is `"SIGPIPE"`; any other error (`ENOSPC`, `EBADF`, `EIO`) as it is.
 */
function writeFd(fd: 1 | 2, text: string | Uint8Array): void {
	const { writeSync } = (outputFs ??= process.getBuiltinModule("node:fs"));
	const buffer = typeof text === "string" ? Buffer.from(text) : text;
	let offset = 0;
	while (offset < buffer.length) {
		try {
			offset += writeSync(fd, buffer, offset);
		} catch (error) {
			const code = isErrnoException(error) ? error.code : undefined;
			if (code !== "EAGAIN") {
				if (fd === 2) {
					return;
				}
				if (code === "EPIPE") {
					// bun-types lacks the `{ name, cause }` constructor overload Node and Bun both support.
					throw Object.assign(new DOMException("Standard output was closed.", "AbortError"), {
						cause: "SIGPIPE",
					});
				}
				throw error;
			}
			Atomics.wait((retryPause ??= new Int32Array(new SharedArrayBuffer(4))), 0, 0, 1);
		}
	}
}

/**
 * Crust's process output, shared by Core's default `stdout`/`stderr` and first-party terminal
 * components so their writes reach each descriptor in call order. Outside Windows it writes
 * synchronously to fd 1 or 2: no `process.stdout`/`process.stderr` (and their `node:stream`
 * load), and no async tail for a `process.exit()` to truncate. Writes queued on those streams
 * by other code are a separate queue and are not ordered with these. Windows keeps the stream
 * writer: its console handling transcodes text, while raw bytes to a legacy console can garble
 * non-ASCII output. Bytes are written unchanged, such as a binary response body. A write to a
 * terminal erases the live frame ({@link registerLiveFrame}) first and redraws it after a complete line.
 * Outside Windows a failed write to stdout throws: an `AbortError` whose `cause` is `"SIGPIPE"`
 * once the reader is gone, else the system error. A failed write to stderr is dropped.
 */
export function writeProcessOutput(fd: 1 | 2, text: string | Uint8Array): void {
	const frame = globals[LIVE_FRAME_KEY];
	if (frame === undefined || interrupting || !isTerminal(fd)) {
		writeRaw(fd, text);
		return;
	}
	interrupting = true;
	try {
		frame.clear();
		writeRaw(fd, text);
		// Mid-line text keeps the row; the frame's next draw replaces it.
		const endsLine = typeof text === "string" ? text.endsWith("\n") : text.at(-1) === 0x0a;
		if (endsLine) {
			frame.redraw();
		}
	} finally {
		interrupting = false;
	}
}

function writeRaw(fd: 1 | 2, text: string | Uint8Array): void {
	if (process.platform === "win32") {
		writeStream(fd === 1 ? process.stdout : process.stderr, text);
	} else {
		writeFd(fd, text);
	}
}

/** A row redrawn in place on the terminal, such as a spinner frame. */
export interface LiveFrame {
	/** Erase the row, leaving the cursor at its start. */
	readonly clear: () => void;
	/** Draw the row again at the cursor. */
	readonly redraw: () => void;
}

/** Guards a frame whose own sink writes through {@link writeProcessOutput}. */
let interrupting = false;

/**
 * Make `frame` the live frame until the returned function runs: while it is live, each
 * {@link writeProcessOutput} to a terminal erases it first and redraws it below a written line,
 * so log lines never keep the frame's text in front of them. A newer frame replaces it.
 */
export function registerLiveFrame(frame: LiveFrame): () => void {
	globals[LIVE_FRAME_KEY] = frame;
	return () => {
		if (globals[LIVE_FRAME_KEY] === frame) {
			globals[LIVE_FRAME_KEY] = undefined;
		}
	};
}

/**
 * Standard error as {@link TerminalOutput}, on the same writer as {@link writeProcessOutput}.
 * It never interrupts a live frame, so a frame can draw through it.
 */
export const processStderr: TerminalOutput = {
	get isTTY() {
		return isTerminal(2);
	},
	// Only drawing on a terminal reads the width, which needs the stream.
	get columns() {
		return process.stderr.columns;
	},
	write: (text) => writeRaw(2, text),
};

/** Line-oriented output callbacks ambiently supplied by Core invocations. */
export interface AmbientTerminalIO extends Pick<TerminalIO, "interactive"> {
	stdout: (text: string) => void;
	stderr: (text: string) => void;
}

const STORAGE_KEY: unique symbol = Symbol.for("crustjs.terminal.io");
const AMBIENT_CALLBACKS_KEY: unique symbol = Symbol.for("crustjs.terminal.ambient-callbacks");
const PROCESS_SIGNAL_KEY: unique symbol = Symbol.for("crustjs.terminal.process-signal");
const LIVE_FRAME_KEY: unique symbol = Symbol.for("crustjs.terminal.live-frame");
type TerminalGlobals = {
	[STORAGE_KEY]?: AsyncLocalStorage<TerminalIO>;
	[AMBIENT_CALLBACKS_KEY]?: WeakMap<TerminalOutput | TerminalIO, AmbientTerminalIO>;
	[PROCESS_SIGNAL_KEY]?: AbortSignal | undefined;
	[LIVE_FRAME_KEY]?: LiveFrame | undefined;
};
// `object &` lifts TypeScript's weak-type check, which rejects `globalThis` for sharing no key
// with the optional slots: their absence is the point, and the annotation stays checked.
const globals: object & TerminalGlobals = globalThis;

// Bundled copies in Core, Prompts, and Progress share process-wide terminal state. Both
// slots are created on first use: a top-level global write is a side effect bundlers keep.
function storage(): AsyncLocalStorage<TerminalIO> {
	return (globals[STORAGE_KEY] ??= new (process.getBuiltinModule(
		"node:async_hooks",
	).AsyncLocalStorage)<TerminalIO>());
}

function ambientCallbacks(): WeakMap<TerminalOutput | TerminalIO, AmbientTerminalIO> {
	return (globals[AMBIENT_CALLBACKS_KEY] ??= new WeakMap());
}

/** Run a function with terminal streams available in its async scope. */
export function withTerminalIO<T>(io: TerminalIO, fn: () => T): T {
	const current = storage().getStore();
	const output = io.output;
	const scope: TerminalIO = {
		// A renderer may not have been selected yet. Its restriction is live and applies to nested scopes.
		get interactive() {
			return current?.interactive ?? io.interactive;
		},
		input: io.input ?? current?.input,
		get output() {
			return output ?? current?.output;
		},
		signal: io.signal ?? current?.signal,
	};
	// Inherit the bridge without forcing its lazy stream into existence.
	const bridge = !output && current && globals[AMBIENT_CALLBACKS_KEY]?.get(current);
	if (bridge) {
		ambientCallbacks().set(scope, bridge);
	}
	return storage().run(scope, fn);
}

/**
 * The signal that cancels terminal interactions here: the async scope's `signal`
 * ({@link withTerminalIO}), else the one {@link withProcessTerminalSignal} set, if any.
 */
export function getTerminalSignal(): AbortSignal | undefined {
	// Read without creating the scope storage: loading `node:async_hooks` costs Bun startup.
	return globals[STORAGE_KEY]?.getStore()?.signal ?? globals[PROCESS_SIGNAL_KEY];
}

/**
 * Make `signal` the process-wide fallback for {@link getTerminalSignal} until `fn` settles.
 * For Core's terminal `execute()`, which owns the process; in-process invocations use the
 * async scope instead.
 */
export async function withProcessTerminalSignal<T>(
	signal: AbortSignal,
	fn: () => Promise<T>,
): Promise<T> {
	const previous = globals[PROCESS_SIGNAL_KEY];
	globals[PROCESS_SIGNAL_KEY] = signal;
	try {
		return await fn();
	} finally {
		globals[PROCESS_SIGNAL_KEY] = previous;
	}
}

/** Return the terminal streams in the current async scope, if any. */
export function getTerminalIO(): TerminalIO | undefined {
	return globals[STORAGE_KEY]?.getStore();
}

function lineBufferedOutput(io: AmbientTerminalIO): TerminalOutput {
	let pending = "";
	// Only injected IO needs a stream; loading `node:stream` eagerly costs Bun startup.
	const output = new (process.getBuiltinModule("node:stream").Writable)({
		decodeStrings: false,
		write(chunk: Buffer | string, _encoding, callback) {
			pending += chunk.toString();
			let newline = pending.indexOf("\n");
			while (newline !== -1) {
				io.stderr(pending.slice(0, newline));
				pending = pending.slice(newline + 1);
				newline = pending.indexOf("\n");
			}
			callback();
		},
	});
	ambientCallbacks().set(output, io);
	return output;
}

/**
 * Run a function with Core's line-oriented output bridged into the terminal stream scope,
 * and the invocation's `signal` as the scope's signal.
 */
export function withAmbientTerminalIO<T>(
	io: AmbientTerminalIO,
	fn: () => T,
	signal?: AbortSignal,
): T {
	const current = storage().getStore();
	const callbacks = ambientCallbacks();
	// Replace an enclosing invocation's bridge, but preserve explicitly supplied terminal streams.
	// A scope registered itself is a bridge not yet made: reading its `output` would make it.
	const inherited = current && !callbacks.has(current) ? current.output : undefined;
	const scope = {
		input: current?.input,
		signal: signal ?? current?.signal,
		interactive: current?.interactive ?? io.interactive,
	};
	if (inherited && !callbacks.has(inherited)) {
		return storage().run({ ...scope, output: inherited }, fn);
	}
	// The stream is made when a prompt or spinner first reads it, not for every invocation.
	let output: TerminalOutput | undefined;
	const store: TerminalIO = {
		...scope,
		get output() {
			return (output ??= lineBufferedOutput(io));
		},
	};
	callbacks.set(store, io);
	return storage().run(store, fn);
}

/** Return Core's line-oriented terminal output in the current async scope, if any. */
export function getAmbientTerminalIO(): AmbientTerminalIO | undefined {
	const store = globals[STORAGE_KEY]?.getStore();
	const callbacks = globals[AMBIENT_CALLBACKS_KEY];
	if (store === undefined || callbacks === undefined) {
		return undefined;
	}
	return (
		callbacks.get(store) ?? (store.output === undefined ? undefined : callbacks.get(store.output))
	);
}
