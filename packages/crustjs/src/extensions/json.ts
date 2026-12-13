import { errorDetails } from "@crustjs/utils/json";
import { errorCode, stringifyJsonValue } from "@crustjs/utils/json";

import { defineExtension } from "../api/extension.ts";
import type { ExtensionContext, ExtensionFactory } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { NoKeys } from "../types.ts";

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

const MAX_HELD_BYTES = 64 * 1024;

/**
 * Adds `--json`: JSON results on stdout, diagnostics and errors on stderr.
 * Generator actions stream NDJSON events and a final result or error unless cancelled.
 * With `.output()` the result replaces human-readable stdout; without a result,
 * up to 64 KiB of that text goes to stderr. Other commands forward it live.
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
			.renderer((ctx) => {
				if (ctx.flags.json !== true) {
					return undefined;
				}
				// Set by Core's `stream()` before a generator action's first event. Once the final
				// result line is out, a later failure goes to stderr so stdout keeps exactly one final line.
				let streaming = false;
				let ended = false;
				let remaining = MAX_HELD_BYTES;
				let held: Array<string | Uint8Array> | undefined = ctx.command.output ? [] : undefined;
				let dropped = false;
				const flush = (): boolean => {
					let lineEnded = true;
					if (!held) {
						return lineEnded;
					}
					const chunks = held;
					held = undefined;
					for (const chunk of chunks) {
						ctx.stderr.write(chunk);
						lineEnded = typeof chunk === "string" ? chunk.endsWith("\n") : chunk.at(-1) === 10;
					}
					if (remaining < 0) {
						ctx.stderr(`${lineEnded ? "" : "\n"}[stdout truncated]`);
						return true;
					}
					return lineEnded;
				};
				// Drop before writing: a broken pipe must not send the result to stderr.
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
						if (dropped || !chunk.length) {
							return;
						}
						if (!held) {
							ctx.stderr.write(chunk);
							return;
						}
						remaining -= Buffer.byteLength(chunk);
						if (remaining >= 0) {
							held.push(typeof chunk === "string" ? chunk : Buffer.from(chunk));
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
