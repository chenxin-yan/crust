import { isTerminal, readInput, writeProcessOutput } from "@crustjs/utils/terminal";

import type { Renderer } from "../api/extension.ts";
import type {
	ExecuteOptions,
	InputStream,
	InvocationIO,
	OutputSink,
	OutputStream,
} from "../types.ts";

const processOutputs: Array<OutputSink | undefined> = [];

/**
 * The process's stdout or stderr, made once: it holds no invocation state. Only a terminal has a
 * width, and reading it needs the stream.
 */
export function processOutput(fd: 1 | 2): OutputSink {
	// Frozen, like the prototype below: both outlive the invocation that reaches them.
	return (processOutputs[fd] ??= Object.freeze<OutputSink>({
		write: (chunk) => writeProcessOutput(fd, chunk),
		get isTTY() {
			return isTerminal(fd);
		},
		get columns() {
			return isTerminal(fd) ? (fd === 1 ? process.stdout : process.stderr).columns : undefined;
		},
	}));
}

const streamState = /* @__PURE__ */ Symbol("state");

/** What one OutputStream writes to. */
interface StreamState {
	readonly sink: OutputSink;
	readonly write: (chunk: string | Uint8Array) => void;
	/**
	 * The routed stdout itself, set when the Renderer selected for its invocation has `result`: a
	 * stream that inherits this state from it is not it.
	 */
	rendersResult?: OutputStream;
}

/** An OutputStream as this module builds it; a stream from elsewhere has no state. */
type StatefulStream = OutputStream & { readonly [streamState]?: StreamState };

/**
 * Whether the Renderer selected for the invocation whose action writes to `stdout` renders the
 * action's result: a Renderer was selected and it has `result`. False without a selected Renderer,
 * and for a stream that is not an invocation's stdout as its action and Contexts receive it.
 */
export function rendersResult(stdout: OutputStream): boolean {
	const stream: StatefulStream = stdout;
	return stream[streamState]?.rendersResult === stdout;
}

/**
 * Every OutputStream's `write`, `isTTY` and `columns`, read-only as before: an invocation makes
 * four streams, and defining the three on each fresh callable cost more than the rest of its setup.
 */
const outputStreamPrototype = /* @__PURE__ */ (() => {
	const prototype = {};
	Object.setPrototypeOf(prototype, Function.prototype);
	Object.defineProperties(prototype, {
		write: {
			get(this: { readonly [streamState]: StreamState }) {
				return this[streamState].write;
			},
		},
		isTTY: {
			get(this: { readonly [streamState]: StreamState }) {
				return this[streamState].sink.isTTY === true;
			},
		},
		columns: {
			get(this: { readonly [streamState]: StreamState }) {
				return this[streamState].sink.columns;
			},
		},
	});
	return Object.freeze(prototype);
})();

export function outputStream(
	sink: OutputSink,
	write: (chunk: string | Uint8Array) => void = (chunk) => sink.write(chunk),
): OutputStream {
	const state: StreamState = { sink, write };
	const stream = (text: string) => write(`${text}\n`);
	Object.setPrototypeOf(stream, outputStreamPrototype);
	// Not enumerable, so a stream still has no own keys and spreads to nothing.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the prototype supplies `write`, `isTTY` and `columns`, which TypeScript cannot see `Object.setPrototypeOf` add.
	return Object.defineProperty(stream, streamState, { value: state }) as OutputStream;
}

type InputSource = NonNullable<NonNullable<ExecuteOptions["io"]>["stdin"]>;

/** One invocation's stdin, and how to release the source it reads. */
interface InvocationStdin {
	readonly stdin: InputStream;
	close(): Promise<void>;
}

/**
 * The process's stdin when `input` is omitted. Each read continues where the last one stopped.
 * `close` ends an injected iterable the reads left unfinished, as leaving a `for await` loop
 * does: a generator runs its `finally`, and a Web stream is unlocked.
 */
export function inputStream(input: InputSource | undefined, signal: AbortSignal): InvocationStdin {
	let iterator: AsyncIterator<string | Uint8Array> | undefined;
	let pulling = false;
	/** No pull is waiting on the source. */
	let idle = true;
	// One item per chunk a read asks for, copied before the next pull: a wrapping stream reads
	// ahead, so a failing or buffer-reusing source would act before the action asked.
	async function* pull(source: InputSource): AsyncGenerator<Uint8Array, void, undefined> {
		signal.throwIfAborted();
		if (pulling) {
			throw new Error("stdin is in use by another reader");
		}
		pulling = true;
		// The rejecter of the pull in flight: racing every pull against one promise that lives for
		// the whole read keeps each settled pull, and under Bun its chunk, until the read ends.
		let stop: ((reason: unknown) => void) | undefined;
		const onAbort = () => stop?.(signal.reason);
		signal.addEventListener("abort", onAbort);
		try {
			const reader = (iterator ??= source[Symbol.asyncIterator]());
			for (;;) {
				const next = await new Promise<IteratorResult<string | Uint8Array>>((resolve, reject) => {
					stop = reject;
					idle = false;
					reader.next().then(resolve, reject);
				});
				idle = true;
				if (next.done) {
					return;
				}
				yield Buffer.from(next.value);
				signal.throwIfAborted();
			}
		} finally {
			signal.removeEventListener("abort", onAbort);
			pulling = false;
		}
	}
	// A Node.js readable is read as it is, so the "in use" check sees its other consumers.
	const stream = () =>
		input &&
		// oxlint-disable-next-line @nkzw/no-instanceof -- `node:stream` has no brand check for `Readable`: `isReadable` reports a stream's state, and a duck-typed test would also accept the async iterables read through `pull`.
		!(input instanceof process.getBuiltinModule("node:stream").Readable)
			? pull(input)
			: readInput(input ?? process.stdin, signal);
	return {
		stdin: {
			get isTTY() {
				return input ? input.isTTY === true : isTerminal(0);
			},
			stream,
			async text() {
				const chunks: Array<Uint8Array> = [];
				for await (const chunk of stream()) {
					chunks.push(chunk);
				}
				return Buffer.concat(chunks).toString("utf8");
			},
		},
		async close() {
			// Nothing was read through `pull`: no source iterator to return.
			if (iterator === undefined) {
				return;
			}
			// shortcut: a throwing `return()` is swallowed, as the source is the caller's; report it
			// through the cleanup-failure path if a host needs to see it.
			const closing = (async () => iterator?.return?.())().catch(() => {});
			// Behind a pull that cancellation abandoned, `return()` settles only when that pull does.
			if (!idle || signal.aborted) {
				return;
			}
			// A source may hold `return()` open (a `tee()` branch waits for its sibling): an abort ends the wait.
			await new Promise<void>((resolve) => {
				// Removed either way: a listener left on a caller's long-lived signal keeps this invocation alive.
				const settle = () => {
					signal.removeEventListener("abort", settle);
					resolve();
				};
				signal.addEventListener("abort", settle);
				void closing.then(settle);
			});
		},
	};
}

/**
 * Routes the Command Action's and Contexts' output through the invocation's Renderer.
 * Writes made before it is chosen, such as by a Context a setup pulled, wait in order.
 */
export interface InvocationOutput {
	/** The invocation's IO, which Extensions write to directly. */
	readonly io: InvocationIO;
	/** What the Command Action and Contexts write through. */
	readonly routed: InvocationIO;
	/** `undefined` until {@link InvocationOutput.choose} runs. */
	readonly renderer: Renderer | undefined;
	/** Choose the renderer (`undefined` keeps the default) and flush waiting writes through it. */
	choose(renderer: Renderer | undefined): void;
}

/** The output of an application without a Renderer: the default is chosen before anything writes, so nothing waits. */
export function directOutput(io: InvocationIO): InvocationOutput {
	return {
		io,
		routed: io,
		renderer: { text: io.stdout.write, diag: io.stderr.write },
		choose() {},
	};
}

/** The output of an application whose Extension selects a Renderer. */
export function routedOutput(io: InvocationIO): InvocationOutput {
	let waiting: Array<readonly [kind: "text" | "diag", chunk: string | Uint8Array]> = [];
	const write = (kind: "text" | "diag", chunk: string | Uint8Array) => {
		if (output.renderer) {
			output.renderer[kind](chunk);
		} else {
			waiting.push([kind, typeof chunk === "string" ? chunk : Buffer.from(chunk)]);
		}
	};
	const stdout: StatefulStream = outputStream(io.stdout, (chunk) => write("text", chunk));
	// A plain field, not a getter: an accessor in an object literal costs more to create than the rest of it.
	const output: InvocationOutput & { renderer: Renderer | undefined } = {
		io,
		routed: {
			stdin: io.stdin,
			stdout,
			stderr: outputStream(io.stderr, (chunk) => write("diag", chunk)),
		},
		renderer: undefined,
		choose(selected) {
			if (selected?.result && stdout[streamState]) {
				stdout[streamState].rendersResult = stdout;
			}
			const chosen = selected ?? { text: io.stdout.write, diag: io.stderr.write };
			output.renderer = chosen;
			const flushed = waiting;
			waiting = [];
			for (const [kind, chunk] of flushed) {
				chosen[kind](chunk);
			}
		},
	};
	return output;
}
