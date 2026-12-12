import { CrustError, defineExtension, errorDetails } from "@crustjs/core";
import type { ExtensionContext, ExtensionFactory, NoKeys } from "@crustjs/core";
import { errorCode, stringifyJsonValue } from "@crustjs/utils/json";

const jsonFlags = {
	json: {
		type: "boolean",
		description: "Print machine-readable JSON output",
	},
} as const;

/** Any Error may opt into JSON details with the `errorDetails` property. */
interface DetailedError extends Error {
	readonly [errorDetails]?: unknown;
}

/**
 * `CrustError` serializes through its own `toJSON()`; any other failure exposes only its message
 * (its name when the message is empty, as Core's `Error:` line shows it), its `code` when
 * `errorCode` accepts it, plus the details an error opts into with the `errorDetails` property.
 */
function errorData(error: unknown) {
	if (error instanceof CrustError) {
		return error.toJSON();
	}
	if (!(error instanceof Error)) {
		return { message: String(error) };
	}
	const message = error.message || String(error);
	const detailed: DetailedError = error;
	const code = errorCode(error);
	const details = detailed[errorDetails];
	const data = code === undefined ? { message } : { code, message };
	return details === undefined ? data : { ...data, details };
}

/** JSON text for `value`, or a clear failure naming `what` when JSON cannot represent it exactly. */
function serialize(value: unknown, what: string): string {
	try {
		return stringifyJsonValue(value).text;
	} catch (error) {
		const reason = error instanceof Error ? ` (${error.message})` : "";
		throw new Error(`--json: ${what} is not JSON data${reason}.`, { cause: error });
	}
}

/** One NDJSON line of a generator action's stream. */
const line = (type: "event" | "result", data: string): string =>
	`{"type":"${type}","data":${data}}`;

/** Per invocation: writes the stdout text its renderer still holds to stderr. */
const flushHeld = /* @__PURE__ */ new WeakMap<ExtensionContext, () => void>();

/**
 * Adds a recursive `--json` flag. With it, the Command Action's result is
 * printed to stdout as one line of JSON (nothing for an `undefined` result),
 * what the action and Contexts write to `stderr` goes to stderr, and failures are
 * written to stderr as JSON. What they write to `stdout` goes to stderr too, live,
 * except in a command that declares `.output()`: it returns data, so its JSON
 * result replaces that text, and the text is written to stderr only when the
 * command returns nothing, fails, or is cancelled. An async generator action
 * streams NDJSON on stdout instead: one `{"type":"event","data":…}` line per
 * yield, then one `{"type":"result","data":…}` or `{"type":"error","error":…}`
 * line. A cancelled invocation (exit code 130, 143 after SIGTERM, or 141 after a
 * closed stdout) ends the stream without that final line, so consumers should check the exit status. Cleanup that fails after a failure
 * was rendered, or while a cancellation unwinds, is written to stderr as one
 * `{"type":"cleanup","error":…}` line. A `PARSE` or `COMMAND_NOT_FOUND` error that
 * stops the invocation before the flag is read is written to stderr as JSON too when
 * the command line gave `--json`, as Core reads flags: not after `--` or as a passthrough argument.
 * A function another Extension's `onError` hook returns does not print a failure under `--json`:
 * the JSON line takes its place. An error that is not a `CrustError` prints its
 * `code` beside its message when that is an identifier-like string. Exit codes are unchanged. Adds a "JSON output" section to the root
 * command's documentation saying so.
 *
 * @see https://crustjs.com/docs/modules/extensions/json
 */
export const json: ExtensionFactory<[], NoKeys, [], typeof jsonFlags> = /* @__PURE__ */ (() =>
	defineExtension("crust:json").factory((extension) =>
		extension
			.flags(jsonFlags)
			.sections(() => [
				{
					command: [],
					title: "JSON output",
					body: "--json prints the command's result as JSON on stdout (NDJSON for streaming commands). Other output goes to stderr; commands that declare an output schema print only the JSON.",
				},
			])
			.renderer(async (ctx) => {
				if (ctx.flags.json !== true) {
					return undefined;
				}
				// Set by Core's `stream()` before a generator action's first event. Once the final
				// result line is out, a later failure goes to stderr so stdout keeps exactly one final line.
				let streaming = false;
				let ended = false;
				// A `.output()` command's result is its data, so its `stdout()` text is held: dropped once a
				// result is out, written to stderr otherwise. shortcut: held text stays in memory until the
				// invocation ends; add a size cap that flushes to stderr if anyone hits it.
				let held: Array<string | Uint8Array> | undefined = ctx.command.output ? [] : undefined;
				let dropped = false;
				/** Writes held text to stderr as it was written; returns whether it left stderr at a line start. */
				const flush = (): boolean => {
					let lineEnded = true;
					if (!held) {
						return lineEnded;
					}
					const chunks = held;
					held = undefined;
					for (const chunk of chunks) {
						ctx.stderr.write(chunk);
						if (chunk.length > 0) {
							lineEnded = typeof chunk === "string" ? chunk.endsWith("\n") : chunk.at(-1) === 10;
						}
					}
					return lineEnded;
				};
				/**
				 * Drop held text, then write a serialized result line: the result replaces the text even when
				 * stdout fails. A serialization failure never gets here, so `error` flushes it.
				 */
				const emit = (data: string) => {
					if (held) {
						held = undefined;
						dropped = true;
					}
					ctx.stdout(data);
				};
				// Cancellations and `run()` failures never reach `result` or `error`.
				flushHeld.set(ctx, flush);
				return {
					text(chunk) {
						if (held) {
							held.push(typeof chunk === "string" ? chunk : Buffer.from(chunk));
						} else if (!dropped) {
							ctx.stderr.write(chunk);
						}
					},
					diag: ctx.stderr.write,
					stream() {
						streaming = true;
					},
					event: (value) => ctx.stdout(line("event", serialize(value, "an event"))),
					result(value) {
						if (value === undefined) {
							// The stream still ends with one result line; an `undefined` result has no `data`.
							if (streaming) {
								ctx.stdout('{"type":"result"}');
							}
							flush();
						} else {
							const data = serialize(value, "the command result");
							emit(streaming ? line("result", data) : data);
						}
						ended = streaming;
					},
					error(error) {
						const lineEnded = flush();
						const data = errorData(error);
						if (streaming && !ended) {
							ctx.stdout(JSON.stringify({ type: "error", error: data }));
						} else {
							// The error JSON is a line of its own, also after held text with no final newline.
							ctx.stderr(`${lineEnded ? "" : "\n"}${JSON.stringify(data)}`);
						}
					},
					// Always stderr, even while streaming, so stdout keeps exactly one final line.
					cleanup: (error) =>
						ctx.stderr(
							JSON.stringify({
								type: "cleanup",
								error: errorData(error),
							}),
						),
				};
			})
			.postRun((ctx) => flushHeld.get(ctx)?.()),
	))();
