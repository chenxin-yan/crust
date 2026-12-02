import { CrustError, defineExtension } from "@crustjs/core";
import type { ExtensionContext, ExtensionFactory, NoKeys } from "@crustjs/core";
import type { errorCode, jsonErrorDetails } from "@crustjs/utils/json";

const jsonFlags = {
	json: {
		type: "boolean",
		description: "Print machine-readable JSON output",
	},
} as const;

// A constant, not `json.id`: `jsonRequested()` must not keep the Extension's definition in a bundle.
const JSON_ID = "crust:json";

/** Any Error may opt into JSON details with the `jsonErrorDetails` property. */
interface DetailedError extends Error {
	readonly [jsonErrorDetails]?: unknown;
}

/**
 * `CrustError` serializes through its own `toJSON()`; any other failure exposes only its message
 * (its name when the message is empty, as Core's `Error:` line shows it), its `code` when
 * `codeOf` (`errorCode`) accepts it, plus the details an error opts into with the `detailsKey`
 * property (`jsonErrorDetails`).
 */
function errorData(error: unknown, detailsKey: typeof jsonErrorDetails, codeOf: typeof errorCode) {
	if (error instanceof CrustError) {
		return error.toJSON();
	}
	if (!(error instanceof Error)) {
		return { message: String(error) };
	}
	const message = error.message || String(error);
	const detailed: DetailedError = error;
	const code = codeOf(error);
	const details = detailed[detailsKey];
	const data = code === undefined ? { message } : { code, message };
	return details === undefined ? data : { ...data, details };
}

/** One NDJSON line of a generator action's stream. */
const line = (type: "event" | "result", data: string): string =>
	`{"type":"${type}","data":${data}}`;

/** Per invocation: writes the stdout text its renderer still holds to stderr. */
const flushHeld = /* @__PURE__ */ new WeakMap<ExtensionContext, () => void>();

/** Invocations whose bound `--json` selected the JSON renderer. */
const rendering = /* @__PURE__ */ new WeakSet<ExtensionContext>();

/** Whether `--json` is its own word before any `--` in `argv`. */
function typedJson(argv: ReadonlyArray<string>): boolean {
	const end = argv.indexOf("--");
	return (end === -1 ? argv : argv.slice(0, end)).includes("--json");
}

/**
 * Whether `json()` renders this invocation's failure: its bound `--json` selected JSON, or the
 * failure came before flags were bound and `--json` was typed before any `--` with `json()`
 * installed. `didYouMean()` leaves an unknown command to `json()` then, whatever the `.extend()` order.
 */
export function jsonRequested(ctx: ExtensionContext): boolean {
	if (flushHeld.has(ctx)) {
		return rendering.has(ctx);
	}
	return typedJson(ctx.argv) && ctx.rootCommand.flags.json?.extension === JSON_ID;
}

/**
 * The JSON text of a failure: `data`, which is `error`'s JSON, alone or as a stream's `type`
 * line. For an unknown command, the parent Command Snapshot its details carry for renderers is
 * left out: `available` already names the commands an agent can call.
 *
 * A replacer does it at the moment `JSON.stringify` reaches `data.details`, so every `toJSON()`
 * runs as it would without this. It hands back the details' other enumerable properties, each
 * read through the details themselves as `JSON.stringify` would read it; the snapshot is the
 * one property never read.
 */
function failureText(
	error: unknown,
	data: ReturnType<typeof errorData>,
	type?: "error" | "cleanup",
): string {
	const printed = type === undefined ? data : { type, error: data };
	if (!(error instanceof CrustError) || !error.is("COMMAND_NOT_FOUND")) {
		return JSON.stringify(printed);
	}
	return JSON.stringify(
		printed,
		function leaveOutParent(this: unknown, key: string, value: unknown) {
			if (
				key !== "details" ||
				this !== data ||
				typeof value !== "object" ||
				value === null ||
				Array.isArray(value)
			) {
				return value;
			}
			return Object.fromEntries(
				Object.keys(value)
					.filter((name) => name !== "parentCommand")
					// oxlint-disable-next-line quality/no-reflect-get -- the details are whatever a caller's `toJSON()` returned, with no type to parse into; each property is read through that object, as `JSON.stringify` reads it, so a proxy or a getter answers as it does there.
					.map((name): [string, unknown] => [name, Reflect.get(value, name)]),
			);
		},
	);
}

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
 * closed stdout), or a failure another Extension's `onError` hook prints, ends
 * the stream without that final line, so consumers should check the exit status. Cleanup that fails after a failure
 * was rendered, or while a cancellation unwinds, is written to stderr as one
 * `{"type":"cleanup","error":…}` line. A `PARSE` error that stops the invocation
 * before the flag is read is written to stderr as JSON too when `--json` was typed
 * before any `--`. Exit codes are unchanged. Adds a "JSON output" section to the root
 * command's documentation saying so.
 *
 * @see https://crustjs.com/docs/modules/extensions/json
 */
export const json: ExtensionFactory<[], NoKeys, [], typeof jsonFlags> =
	/* @__PURE__ */ defineExtension(JSON_ID).factory((extension) =>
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
					// Flags were bound, so `onError` must not go back to raw argv.
					flushHeld.set(ctx, () => {});
					return undefined;
				}
				rendering.add(ctx);
				// Loaded only under --json, keeping it out of every CLI's startup.
				const jsonUtils = await import("@crustjs/utils/json");
				/** JSON text for `value`, or a clear failure naming `what` when JSON cannot represent it exactly. */
				const serialize = (value: unknown, what: string): string => {
					try {
						return JSON.stringify(jsonUtils.parseJsonValue(value), (_key, item: unknown) => {
							if (Object.is(item, -0)) {
								throw new TypeError("-0 does not survive JSON");
							}
							return item;
						});
					} catch (error) {
						const reason = error instanceof Error ? ` (${error.message})` : "";
						throw new Error(`--json: ${what} is not JSON data${reason}.`, { cause: error });
					}
				};
				// Set by Core's `stream()` before a generator action's first event. Once the final
				// result line is out, a later failure goes to stderr so stdout keeps exactly one final line.
				let streaming = false;
				let ended = false;
				// A `.output()` command's result is its data, so its `stdout()` text is held: dropped once a
				// result is out, written to stderr otherwise. shortcut: held text stays in memory until the
				// invocation ends; add a size cap that flushes to stderr if anyone hits it.
				let held: Array<string | Uint8Array> | undefined = ctx.command.output ? [] : undefined;
				let dropped = false;
				const flush = () => {
					if (!held) {
						return;
					}
					const chunks = held;
					held = undefined;
					for (const chunk of chunks) {
						ctx.stderr.write(chunk);
					}
				};
				/** Write a serialized result line and drop held text. A serialization failure never gets here, so `error` flushes it. */
				const emit = (data: string) => {
					ctx.stdout(data);
					if (held) {
						held = undefined;
						dropped = true;
					}
				};
				// Cancellations, `run()` failures and errors an `onError` hook prints never reach `result` or `error`.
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
						flush();
						const data = errorData(error, jsonUtils.jsonErrorDetails, jsonUtils.errorCode);
						if (streaming && !ended) {
							ctx.stdout(failureText(error, data, "error"));
						} else {
							ctx.stderr(failureText(error, data));
						}
					},
					// Always stderr, even while streaming, so stdout keeps exactly one final line.
					cleanup: (error) =>
						ctx.stderr(
							failureText(
								error,
								errorData(error, jsonUtils.jsonErrorDetails, jsonUtils.errorCode),
								"cleanup",
							),
						),
				};
			})
			.postRun((ctx) => flushHeld.get(ctx)?.())
			// Argv that fails to parse never selects the renderer, but the person still asked for JSON.
			.onError((error, ctx) => {
				if (
					flushHeld.has(ctx) ||
					!(error instanceof CrustError) ||
					!(error.is("PARSE") || error.is("COMMAND_NOT_FOUND"))
				) {
					return undefined;
				}
				// shortcut: on a `PARSE` failure before binding, a `--json` meant for a passthrough argument also selects JSON here, since the hook cannot see where passthrough starts; upgrade if Core reports that boundary.
				if (!typedJson(ctx.argv)) {
					return undefined;
				}
				return () => ctx.stderr(failureText(error, error.toJSON()));
			}),
	);
