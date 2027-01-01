import { errorDetails } from "@crustjs/utils/json";
import { errorCode, stringifyJsonValue } from "@crustjs/utils/json";

import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { NoKeys, OutputStream } from "../types.ts";

const JSON_OUTPUT = "crust:json";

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

/** Include direct hook writes in framing, not just the chunks routed through this Renderer. */
function writeLine(stream: OutputStream, text: string): void {
	stream(stream.lineEnded ? text : `\n${text}`);
}

/** One NDJSON line of a generator action's stream. */
const line = (type: "event" | "result", data: string): string =>
	`{"type":"${type}","data":${data}}`;

/**
 * Adds `--json`: no prompts, JSON results on stdout, diagnostics and errors on stderr.
 * Generator actions stream NDJSON events and a final result or error unless cancelled.
 * Explicit action and Context writes go to stderr as they arrive.
 *
 * @see https://crustjs.com/docs/modules/extensions/json
 */
export const json: ExtensionFactory<
	[],
	NoKeys,
	[],
	{ global: typeof jsonFlags },
	[],
	never,
	NoKeys,
	NoKeys,
	typeof JSON_OUTPUT,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(JSON_OUTPUT, { scope: "root" }).factory((extension) =>
		extension
			.globalFlags(jsonFlags)
			.sections(() => [
				{
					command: [],
					title: "JSON output",
					body: "--json prints the command's result as JSON on stdout (NDJSON for streaming commands). Explicit action and Context output goes to stderr.",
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
				const writeRecord = (data: unknown) => writeLine(ctx.stderr, JSON.stringify(data));
				return {
					interactive: false,
					text: ctx.stderr.write,
					diag: ctx.stderr.write,
					diagnostic: ({ code, level, message, details }) =>
						writeRecord({ type: "diagnostic", code, level, message, details }),
					stream() {
						streaming = true;
					},
					event: (value) => writeLine(ctx.stdout, line("event", serialize(value, "an event"))),
					result(value) {
						if (value === undefined) {
							// The stream still ends with one result line; an `undefined` result has no `data`.
							if (streaming) {
								writeLine(ctx.stdout, '{"type":"result"}');
							}
						} else {
							const data = serialize(value, "the command result");
							writeLine(ctx.stdout, streaming ? line("result", data) : data);
						}
						ended = streaming;
					},
					error(error) {
						const data = errorData(error);
						if (streaming && !ended) {
							writeLine(ctx.stdout, JSON.stringify({ type: "error", error: data }));
						} else {
							writeRecord(data);
						}
					},
					// Always stderr, even while streaming, so stdout keeps exactly one final line.
					cleanup: (error) => writeRecord({ type: "cleanup", error: errorData(error) }),
				};
			}),
	))();
