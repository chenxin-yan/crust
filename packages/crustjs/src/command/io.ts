import { isTerminal, readInput, writeProcessOutput } from "@crustjs/utils/terminal";

import type { Renderer } from "../api/extension.ts";
import { Diagnostic } from "../diagnostic.ts";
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
	lineEnded: boolean;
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
 * Every OutputStream's read-only properties: an invocation makes
 * four streams, and defining the properties on each fresh callable cost more than the rest of its setup.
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
		lineEnded: {
			get(this: { readonly [streamState]: StreamState }) {
				return this[streamState].lineEnded;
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
	write: OutputSink["write"] = (chunk) => sink.write(chunk),
	afterWrite?: OutputSink["write"],
): OutputStream {
	const state: StreamState = {
		sink,
		lineEnded: true,
		write(chunk) {
			write(chunk);
			if (chunk.length) {
				state.lineEnded = typeof chunk === "string" ? chunk.endsWith("\n") : chunk.at(-1) === 10;
			}
			// A live run() observer can write again. Commit the captured line boundary first.
			afterWrite?.(chunk);
		},
	};
	const stream = (text: string) => state.write(`${text}\n`);
	Object.setPrototypeOf(stream, outputStreamPrototype);
	// Not enumerable, so a stream still has no own keys and spreads to nothing.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the prototype supplies the stream properties, which TypeScript cannot see `Object.setPrototypeOf` add.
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
	let pending = false;
	let done = false;
	// One item per chunk a read asks for, copied before the next pull: a wrapping stream reads
	// ahead, so a failing or buffer-reusing source would act before the action asked.
	async function* pull(source: InputSource): AsyncGenerator<Uint8Array, void, undefined> {
		signal.throwIfAborted();
		if (done) {
			return;
		}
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
					pending = true;
					reader.next().then(resolve, reject);
				});
				pending = false;
				if (next.done) {
					done = true;
					return;
				}
				yield Buffer.from(next.value);
				signal.throwIfAborted();
			}
		} finally {
			signal.removeEventListener("abort", onAbort);
			pending = false;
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
			if (done || !iterator?.return) {
				return;
			}
			// A pending pull or a tee's other branch can keep return() open indefinitely.
			const closing = iterator.return();
			if (pending || signal.aborted) {
				void closing.catch(() => {});
				return;
			}
			await new Promise<void>((resolve, reject) => {
				const onAbort = () => resolve();
				signal.addEventListener("abort", onAbort, { once: true });
				void closing
					.then(() => resolve(), reject)
					.finally(() => signal.removeEventListener("abort", onAbort));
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

type Streams = Omit<InvocationIO, "report">;

// TypeScript allows async callbacks in void slots. Synchronous writes cannot
// await them, but a rejection must not become an unhandled rejection in the host.
export function ignoreRejection(result: unknown): void {
	if (result !== undefined) {
		void Promise.resolve(result).catch(() => {});
	}
}

function renderDiagnostic(renderer: Renderer, record: Diagnostic): void {
	try {
		if (renderer.diagnostic) {
			ignoreRejection(renderer.diagnostic(record));
			return;
		}
	} catch {
		// A broken diagnostic renderer must not turn a successful action into a failure.
	}
	try {
		ignoreRejection(renderer.diag(`${record.message}\n`));
	} catch {
		// Advice is best effort, even if the writer itself fails.
	}
}

function reporter(
	capture: Array<Diagnostic> | undefined,
	send: InvocationIO["report"],
): InvocationIO["report"] {
	return (record) => {
		if (!Diagnostic.matches(record)) {
			throw new TypeError("report expects a record from defineDiagnostic in this copy of crustjs");
		}
		capture?.push(record);
		send(record);
	};
}

/** The output of an application without a Renderer: nothing waits. */
export function directOutput(streams: Streams, capture?: Array<Diagnostic>): InvocationOutput {
	// No selector: keep Renderer callbacks and rejection handling out of plain CLIs.
	const io = {
		...streams,
		report: reporter(capture, (record) => {
			try {
				streams.stderr(record.message);
			} catch {
				// Advisory output cannot fail the command.
			}
		}),
	};
	return {
		io,
		routed: io,
		renderer: { text: io.stdout.write, diag: io.stderr.write },
		choose() {},
	};
}

/** The output of an application whose Extension selects a Renderer. */
export function routedOutput(streams: Streams, capture?: Array<Diagnostic>): InvocationOutput {
	const waiting: Array<
		readonly ["text" | "diag", string | Uint8Array] | readonly ["diagnostic", Diagnostic]
	> = [];
	const write = (kind: "text" | "diag", chunk: string | Uint8Array) => {
		if (output.renderer) {
			output.renderer[kind](chunk);
		} else {
			waiting.push([kind, typeof chunk === "string" ? chunk : Buffer.from(chunk)]);
		}
	};
	const report = reporter(capture, (record) => {
		if (output.renderer) {
			renderDiagnostic(output.renderer, record);
		} else {
			waiting.push(["diagnostic", record]);
		}
	});
	const stdout: StatefulStream = outputStream(streams.stdout, (chunk) => write("text", chunk));
	// A plain field, not a getter: an accessor in an object literal costs more to create than the rest of it.
	const output: InvocationOutput & { renderer: Renderer | undefined } = {
		io: { ...streams, report },
		routed: {
			stdin: streams.stdin,
			stdout,
			stderr: outputStream(streams.stderr, (chunk) => write("diag", chunk)),
			report,
		},
		renderer: undefined,
		choose(selected) {
			if (selected?.result && stdout[streamState]) {
				stdout[streamState].rendersResult = stdout;
			}
			const chosen = selected ?? { text: streams.stdout.write, diag: streams.stderr.write };
			output.renderer = chosen;
			// Stop ordinary writes on the first failure, but finish delivering advice.
			let failure: { error: unknown } | undefined;
			for (const [kind, chunk] of waiting) {
				if (kind === "diagnostic") {
					renderDiagnostic(chosen, chunk);
				} else if (!failure) {
					try {
						chosen[kind](chunk);
					} catch (error) {
						failure = { error };
					}
				}
			}
			waiting.length = 0;
			if (failure) {
				throw failure.error;
			}
		},
	};
	return output;
}
