import { CrustError, declareOutput, defineCommand } from "@crustjs/core";
import type {
	CommandDefinition,
	CommandShape,
	ContextFactory,
	ContextMap,
	FlagsDef,
	InputStream,
	NoKeys,
} from "@crustjs/core";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import { baseOriginUrl, fetchNextPage, resolveUrl } from "./client.ts";
import type { ApiClient } from "./client.ts";
import type { DefineApiOptions } from "./define-api.ts";
import type { PreviewCommandDefinition, PreviewShape } from "./preview.ts";
import { ApiResponseError } from "./request.ts";
import {
	childValue,
	isLocalRef,
	mergeParameters,
	rawOperations,
	refTarget,
	specPaths,
} from "./spec-traversal.ts";

/**
 * A JSON object a caller holds in memory. Not typed as JSON values: for an imported `.json` file,
 * TypeScript types a key that some items of an array omit as `undefined` on the others, which a
 * type of JSON values rejects.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- TypeScript can infer optional `undefined` members in heterogeneous imported JSON; in-memory documents therefore accept unknown property values without a whole-document validation pass.
export type GivenJson = Readonly<Record<string, unknown>>;

/**
 * An OpenAPI document a caller holds in memory; `api --list` and `--spec` read only `paths` and
 * local `$ref` targets. Keys of `paths` not starting with `/`, such as `x-*` extensions, are
 * skipped.
 */
export interface OpenApiSpec extends GivenJson {
	readonly paths?: GivenJson | undefined;
}

/** An OpenAPI document as the JSON data it is: read from a file, or a caller's {@link OpenApiSpec}. */
export type SpecDocument = JsonObject;

/**
 * A request for {@link ApiClient.fetch}; without `init`, the previous request's is reused.
 * `init.auth: false` sends it without credentials, as for a public operation.
 */
export interface ApiRequest {
	readonly path: string;
	readonly init?: Parameters<ApiClient["fetch"]>[1] | undefined;
}

/** A page request `--paginate` sent, with its method as sent: `paginate` may change a reused `init` afterwards. */
export interface SentPage extends ApiRequest {
	readonly method: string;
}

/**
 * The page request after `previous` for `next`, a `paginate` result; fails when `next` repeats
 * `previous` (same URL and method, `init` reused) instead of looping.
 */
export function nextPage(
	baseUrl: string,
	previous: SentPage,
	next: ApiRequest,
	pageNumber: number,
): SentPage {
	const init = next.init ?? previous.init;
	const method = init?.method ?? "GET";
	const url = resolveUrl(baseUrl, next.path).href;
	// shortcut: compares only with the previous request, so a longer cycle (A→B→A) still loops; upgrade to a seen-set if that shows up.
	if (
		init === previous.init &&
		method === previous.method &&
		url === resolveUrl(baseUrl, previous.path).href
	) {
		throw new Error(
			`--paginate: page ${pageNumber} repeats the previous request (${method} ${withoutQuery(url)})`,
		);
	}
	return { path: next.path, init, method };
}

type ListedOperation = {
	method: string;
	path: string;
	operationId?: string;
	summary?: string;
	/** The code of the problem that leaves its generated command out. */
	unavailable?: string;
};

/**
 * Each operation's method, path, the `operationId` and `summary` the spec has, and the code of the
 * problem that leaves it out of the generated commands.
 */
function listOperations(
	spec: SpecDocument,
	unavailable: ReadonlyMap<string, string>,
): Array<ListedOperation> {
	return rawOperations(spec).map(({ method, path, operation }) => {
		const { operationId, summary } = operation;
		const code = unavailable.get(`${method.toUpperCase()} ${path}`);
		// In this key order: `api --list` prints the values in order, and `--json` the object.
		const listed: ListedOperation = { method: method.toUpperCase(), path };
		if (typeof operationId === "string" && operationId !== "") {
			listed.operationId = operationId;
		}
		if (typeof summary === "string" && summary !== "") {
			listed.summary = summary;
		}
		if (code !== undefined) {
			listed.unavailable = code;
		}
		return listed;
	});
}

/**
 * `value` with local `$ref`s (`#/...`) followed, each target written once: a target used once is
 * inlined, keeping sibling keys; one used more often, or recursively, keeps its `$ref`s and is
 * written once under `$refs`, keyed by the `$ref` text. Inlining every use instead grows
 * exponentially with shared schemas, as in large public specs.
 */
function resolveRefs(value: JsonValue, spec: SpecDocument): JsonValue {
	const targets = new Map<string, JsonValue | undefined>();
	const target = (ref: string): JsonValue | undefined => {
		if (!targets.has(ref)) {
			targets.set(ref, refTarget(spec, ref));
		}
		return targets.get(ref);
	};
	// Uses of each resolvable `$ref`, and its target, counting every target's own `$ref`s once.
	const uses = new Map<string, { count: number; readonly target: JsonValue }>();
	const count = (node: JsonValue): void => {
		if (typeof node !== "object" || node === null) {
			return;
		}
		for (const item of Object.values(node)) {
			count(item);
		}
		const $ref = isJsonObject(node) ? node.$ref : undefined;
		if (!isLocalRef($ref)) {
			return;
		}
		const found = target($ref);
		if (found === undefined) {
			return;
		}
		const use = uses.get($ref);
		if (use !== undefined) {
			use.count++;
			return;
		}
		uses.set($ref, { count: 1, target: found });
		count(found);
	};
	count(value);

	const refs: JsonObject = {};
	const writeEntries = (node: JsonObject): JsonObject =>
		Object.fromEntries(
			Object.entries(node).map(([key, item]): [string, JsonValue] => [
				key,
				key === "$ref" ? item : write(item),
			]),
		);
	const write = (node: JsonValue): JsonValue => {
		if (Array.isArray(node)) {
			return node.map(write);
		}
		if (!isJsonObject(node)) {
			return node;
		}
		const { $ref, ...siblings } = node;
		if (isLocalRef($ref)) {
			const use = uses.get($ref);
			if (use?.count === 1) {
				const resolved = write(use.target);
				return isJsonObject(resolved) ? { ...resolved, ...writeEntries(siblings) } : resolved;
			}
			if (use !== undefined && !Object.hasOwn(refs, $ref)) {
				// Claimed before writing, so a recursive use stays a `$ref`.
				refs[$ref] = null;
				refs[$ref] = write(use.target);
			}
		}
		return writeEntries(node);
	};
	const written = write(value);
	// Only an object or an array holds a `$ref`; an array's items become index keys beside `$refs`.
	return Object.keys(refs).length > 0 && typeof written === "object" && written !== null
		? { ...Object.fromEntries(Object.entries(written)), $refs: refs }
		: written;
}

/**
 * The path item for a spec path, or the operation with that `operationId` with its method, path,
 * and the path item's shared `parameters`; local `$ref`s resolved by {@link resolveRefs}.
 */
function specFor(spec: SpecDocument, target: string): JsonValue {
	// Own paths only, as `api --list` lists them: an in-memory spec's `paths` may inherit keys.
	const item = target.startsWith("/") ? childValue(specPaths(spec), target) : undefined;
	if (item !== undefined) {
		return resolveRefs(item, spec);
	}
	const matches = rawOperations(spec).filter(({ operation }) => operation.operationId === target);
	const [match] = matches;
	if (match === undefined) {
		throw new Error(`No operation or path "${target}" in the OpenAPI spec`);
	}
	if (matches.length > 1) {
		const candidates = matches.map(({ method, path }) => `${method.toUpperCase()} ${path}`);
		throw new Error(
			`The operationId "${target}" is ambiguous in the OpenAPI spec (${candidates.join(", ")}): pass a path instead`,
		);
	}
	const { method, path, operation, shared } = match;
	const parameters = mergeParameters(spec, shared, operation.parameters);
	const resolved: JsonObject = { method: method.toUpperCase(), path, ...operation };
	if (parameters.length > 0) {
		resolved.parameters = parameters;
	}
	return resolveRefs(resolved, spec);
}

const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** `key=value`; `true`, `false`, `null`, and JSON numbers become JSON values, like `gh api -F`. */
function parseField(field: string): [string, string | number | boolean | null] {
	const at = field.indexOf("=");
	if (at <= 0) {
		throw new CrustError("PARSE", "Invalid -F value: expected key=value.", { flag: "field" });
	}
	const value = field.slice(at + 1);
	if (value === "true" || value === "false") {
		return [field.slice(0, at), value === "true"];
	}
	if (value === "null") {
		return [field.slice(0, at), null];
	}
	if (!JSON_NUMBER.test(value)) {
		return [field.slice(0, at), value];
	}
	const number = Number(value);
	// JSON.stringify would send Infinity as null.
	if (!Number.isFinite(number)) {
		throw new CrustError(
			"PARSE",
			`Invalid -F value for "${field.slice(0, at)}": the number is out of range.`,
			{ flag: "field" },
		);
	}
	return [field.slice(0, at), number];
}

/** RFC 9110 `token`, the grammar of a method. */
const METHOD_TOKEN = /^[!#$%&'*+.^_`|~\w-]+$/;

/** The method to send for `-X`, upper-cased, failing before any request for one fetch() would not send. */
function parseMethod(method: string): string {
	if (!METHOD_TOKEN.test(method)) {
		throw new CrustError(
			"PARSE",
			"Invalid -X value: expected an HTTP method such as GET or PATCH, without spaces.",
			{ flag: "method" },
		);
	}
	// Like `gh api`. fetch() upper-cases only some methods and skips PATCH, so `patch` would get a 405.
	const normalized = method.toUpperCase();
	// Bun's fetch() sends a method it does not know as GET; Request shows what would be sent.
	// TODO: only the catch is needed once https://github.com/oven-sh/bun/issues/42497 is fixed.
	let sent: string | undefined;
	try {
		sent = new Request("http://localhost/", { method: normalized }).method;
	} catch {
		// A method fetch() forbids, such as CONNECT on Node.
	}
	if (sent !== normalized) {
		const problem = sent === undefined ? "cannot send it" : `would send it as ${sent}`;
		throw new CrustError("PARSE", `-X ${normalized}: this runtime's fetch() ${problem}.`, {
			flag: "method",
		});
	}
	return normalized;
}

function parseHeader(header: string): [string, string] {
	const at = header.indexOf(":");
	if (at <= 0) {
		throw new CrustError("PARSE", 'Invalid -H value: expected "Name: value".', { flag: "header" });
	}
	const entry: [string, string] = [header.slice(0, at).trim(), header.slice(at + 1).trim()];
	try {
		new Headers().append(...entry);
	} catch {
		// Neither the text nor the platform's error (which may quote it): a header can hold a token.
		throw new CrustError(
			"PARSE",
			"Invalid -H value: the header name or value has characters HTTP does not allow.",
			{ flag: "header" },
		);
	}
	return entry;
}

/** Inline text, `@path` (relative to the working directory, `~` expanded), or `-` (all of stdin). */
async function readBody(value: string, signal: AbortSignal, stdin: InputStream): Promise<string> {
	if (value !== "-" && !value.startsWith("@")) {
		return value;
	}
	try {
		return value === "-"
			? await stdin.text()
			: process
					.getBuiltinModule("node:fs")
					.readFileSync((await import("@crustjs/utils/path")).expandHome(value.slice(1)), "utf8");
	} catch (error) {
		// Cancellation stays an abort, not a PARSE failure.
		if (signal.aborted && error === signal.reason) {
			throw error;
		}
		const name = value === "-" ? "stdin" : `"${value.slice(1)}"`;
		const reason = error instanceof Error ? ` (${error.message})` : "";
		throw new CrustError("PARSE", `--body: cannot read ${name}${reason}`, {
			flag: "body",
		}).withCause(error);
	}
}

/** The request flags of `api <path>`, which `api preview` takes too. */
export const requestFlags = {
	method: {
		type: "string",
		short: "X",
		description: "HTTP method; default GET, or POST with fields or a body",
	},
	header: {
		type: "string",
		short: "H",
		multiple: true,
		description: "Request header, 'Key: Value'",
	},
	field: {
		type: "string",
		short: "F",
		multiple: true,
		description: "key=value; true, false, null, and numbers are sent as JSON",
	},
	body: { type: "string", description: "Request body: inline, @file, or - for stdin" },
} as const;

export type ApiRequestFlags = typeof requestFlags;

/** What `api <path>` sends for its request flags: `path` is the URL when `-F` fields went in its query. */
export interface PassThroughRequest {
	readonly url: URL;
	readonly path: string;
	readonly method: string;
	readonly headers: Headers;
	readonly body?: string;
}

/**
 * The request `api <path>` sends for its request flags, with `--body` read by `readBodyFrom`,
 * failing with a `PARSE` error, before any request, for a path off the base URL's origin or a flag
 * value it cannot send.
 */
export async function passThroughRequest(
	baseUrl: string,
	requestPath: string,
	flags: {
		readonly method?: string | undefined;
		readonly header?: ReadonlyArray<string> | undefined;
		readonly field?: ReadonlyArray<string> | undefined;
		readonly body?: string | undefined;
	},
	signal: AbortSignal,
	readBodyFrom: (value: string, signal: AbortSignal) => Promise<string>,
): Promise<PassThroughRequest> {
	let url: URL;
	try {
		url = baseOriginUrl(baseUrl, requestPath);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new CrustError("PARSE", message, { argument: "path" }).withCause(error);
	}

	const fields = (flags.field ?? []).map(parseField);
	const body = flags.body === undefined ? undefined : await readBodyFrom(flags.body, signal);
	const method = parseMethod(
		flags.method ?? (fields.length > 0 || body !== undefined ? "POST" : "GET"),
	);
	const headers = new Headers((flags.header ?? []).map(parseHeader));
	let path = requestPath;
	let requestBody = body;
	if (fields.length > 0) {
		// Fields go in the query when the method takes no body or --body is the body.
		if (body !== undefined || method === "GET" || method === "HEAD") {
			const query = new URLSearchParams(
				fields.map(([key, value]): [string, string] => [key, String(value)]),
			).toString();
			// Through `url.search`, so a `#fragment` does not swallow the query and the
			// path's own query stays as written (`searchParams` would re-encode it).
			url.search = url.search === "" ? query : `${url.search.slice(1)}&${query}`;
			path = url.href;
		} else {
			// A JSON object holds one value per key: a repeated key would silently keep only the last.
			// The query keeps every value, as a list parameter is sent (`tag=a&tag=b`).
			const keys = new Set<string>();
			for (const [key] of fields) {
				if (keys.has(key)) {
					throw new CrustError(
						"PARSE",
						`Invalid -F value for "${key}": the key is given more than once in a JSON body. Send a list or a nested value as JSON with --body.`,
						{ flag: "field" },
					);
				}
				keys.add(key);
			}
			requestBody = JSON.stringify(Object.fromEntries(fields));
		}
	}
	if (requestBody !== undefined && !headers.has("content-type")) {
		headers.set("content-type", "application/json");
	}
	return { url, path, method, headers, ...(requestBody !== undefined && { body: requestBody }) };
}

const pathArg = {
	name: "path",
	type: "string",
	description: "Request path below the API base URL, e.g. /users",
} as const;

const browseFlags = {
	list: { type: "boolean", description: "List the API's operations" },
	spec: { type: "string", description: "Print the OpenAPI definition of an operationId or path" },
} as const;

const paginateFlag = {
	paginate: {
		type: "boolean",
		description: "Fetch every page, printing each response body as one JSON line",
	},
} as const;

type ApiFlags = typeof browseFlags & ApiRequestFlags & typeof paginateFlag;

/** The contributed `api` command, spelled out because `defineApi()` needs a declared type. */
export type ApiCommandDefinition<
	Operations = unknown,
	AuthDeps extends ContextMap = NoKeys,
	// The flags of the Contexts the client's `auth` reads, which `api` parses.
	AuthFlags extends FlagsDef = NoKeys,
> = CommandDefinition<
	"api",
	readonly [],
	CommandShape<
		readonly [typeof pathArg],
		// `ApiFlags` alone without them: an intersection with `{}` makes every typed `run(["api"])` cost more.
		keyof AuthFlags extends never ? ApiFlags : ApiFlags & AuthFlags,
		{ readonly preview: PreviewShape },
		JsonValue | undefined,
		NoKeys,
		undefined
	>,
	{ api: ApiClient<Operations, AuthDeps> } & AuthDeps
>;

/**
 * The `api` command over the `client` Context: `api --list` and `api --spec <operationId|path>`
 * read the spec from `loadSpec`, and `api --list` marks the `unavailable` operations; `api <path>` sends a request through the client, prints the
 * response body to stdout (its exact bytes to a pipe or file; as text to a terminal, failing
 * instead for a binary body), and fails with {@link ApiResponseError} on a non-2xx status. It
 * declares `.output()` and returns its data as well: the operations, the definition, or the parsed
 * response body. A Renderer such as `json()`'s prints that result in place of the text. `--paginate`
 * prints each page as one JSON line, and under `json()`'s `--json` returns every page body in one
 * array instead.
 */
export function createApiCommand(
	client: ContextFactory<"api", void, ApiClient>,
	loadSpec: () => Promise<SpecDocument>,
	{
		baseUrl,
		paginate,
		unavailable,
		preview,
	}: Pick<DefineApiOptions, "baseUrl" | "paginate"> & {
		/** The code of the problem that leaves each such operation out, by `METHOD path`. */
		readonly unavailable: () => ReadonlyMap<string, string>;
		/** The `api preview` subcommand. */
		readonly preview: PreviewCommandDefinition;
	},
): ApiCommandDefinition {
	return defineCommand(
		"api",
		{
			description:
				"Send a request to any endpoint, or browse the OpenAPI spec; prefer a specific command when one exists",
		},
		(command) =>
			command
				.use(client)
				.add(preview)
				.args(pathArg)
				.flags({ ...browseFlags, ...requestFlags, ...paginateFlag })
				// The text for a person goes to stdout and the data is the result: a Renderer that prints
				// results (`json()`) prints the data in place of the text.
				.output(declareOutput<JsonValue | undefined>())
				.action(async ({ args, flags, ctx, signal, stdin, stdout, stderr }) => {
					const browse = flags.list ? "list" : flags.spec !== undefined ? "spec" : undefined;
					if (flags.list && flags.spec !== undefined) {
						throw new CrustError("PARSE", "Flags --list and --spec cannot be used together", {
							flag: "spec",
						});
					}
					if (
						browse !== undefined &&
						(args.path !== undefined ||
							flags.method !== undefined ||
							flags.header !== undefined ||
							flags.field !== undefined ||
							flags.body !== undefined ||
							flags.paginate)
					) {
						throw new CrustError(
							"PARSE",
							`--${browse} sends no request: leave out the path, -X, -H, -F, --body and --paginate.`,
							{ flag: browse },
						);
					}
					if (flags.list) {
						const listed = listOperations(await loadSpec(), unavailable());
						for (const { unavailable: code, ...entry } of listed) {
							const mark = code === undefined ? [] : [`[unavailable: ${code}]`];
							stdout([...Object.values(entry), ...mark].join(" "));
						}
						return listed;
					}
					if (flags.spec !== undefined) {
						const found = specFor(await loadSpec(), flags.spec);
						stdout(JSON.stringify(found));
						return found;
					}
					if (args.path === undefined) {
						throw new CrustError(
							"VALIDATION",
							'Missing required argument "<path>" (or pass --list or --spec)',
						);
					}
					const givenPath = args.path;
					if (flags.paginate && paginate === undefined) {
						throw new Error("--paginate: this CLI does not configure pagination");
					}
					const {
						path,
						method,
						headers,
						body: requestBody,
					} = await passThroughRequest(baseUrl, givenPath, flags, signal, (value) =>
						readBody(value, signal, stdin),
					);

					const api = await ctx.api;
					/** The response and body of each page: just one without --paginate. Fails after a non-2xx page. */
					async function* pages(): AsyncGenerator<Page> {
						let request: SentPage = {
							path,
							init: { method, headers, ...(requestBody !== undefined && { body: requestBody }) },
							method,
						};
						// What messages show: the request's path as given, never a query added by -F.
						let shown = givenPath;
						let response = await api.fetch(request.path, request.init);
						for (let pageNumber = 2; ; pageNumber++) {
							const page = flags.paginate ? response.clone() : undefined;
							yield { response, bytes: new Uint8Array(await response.arrayBuffer()) };
							if (!response.ok) {
								throw new ApiResponseError(
									response,
									`${request.method} ${withoutQuery(shown)}: HTTP ${response.status} ${response.statusText}`.trimEnd(),
								);
							}
							const next: ApiRequest | undefined =
								page && paginate ? await paginate(page) : undefined;
							if (next === undefined) {
								return;
							}
							request = nextPage(baseUrl, request, next, pageNumber);
							shown = next.path;
							response = await fetchNextPage(api, request.path, request.init);
						}
					}

					// shortcut: reads json()'s flag where nothing in Core tells the action what it needs: that its
					// stdout bytes are held, and written to stderr when no result replaces them. A binary body has
					// no result to replace them, and printed --paginate pages would all be held and replayed to
					// stderr on a failure. Drop it once Core tells an action its stdout is replaced.
					const json = "json" in flags && flags.json === true;

					/** Prints each page's body, and yields a successful page's text body as JSON data; with --paginate, under --json only. */
					async function* bodies(): AsyncGenerator<JsonValue, undefined> {
						// Why a binary body cannot be printed; undefined when stdout is a pipe or file, which gets
						// every body's exact bytes, like gh api and curl. A page is one NDJSON line, JSON cannot
						// hold bytes, and raw bytes can garble a terminal.
						let refusal: string | undefined;
						if (flags.paginate) {
							refusal = "--paginate prints only text and JSON bodies";
						} else if (json) {
							refusal =
								"--json prints only text and JSON bodies, so run without it to write the bytes to stdout";
						} else if (stdout.isTTY) {
							refusal = "redirect or pipe stdout to save it instead of printing it to the terminal";
						}
						for await (const { response, bytes } of pages()) {
							const text = bodyText(bytes);
							if (text === undefined) {
								if (refusal === undefined) {
									stdout.write(bytes);
								} else if (response.ok) {
									const type = response.headers.get("content-type") ?? "no Content-Type";
									throw new Error(
										`api: ${flags.paginate ? "a --paginate page" : "the response"} body is binary (${type}); ${refusal}`,
									);
								}
								continue;
							}
							if (flags.paginate) {
								if (!json) {
									stdout(compactJson(text));
								} else if (!response.ok) {
									if (text !== "") {
										stderr(text.replace(/\r?\n$/, ""));
									}
								} else {
									yield bodyValue(text);
								}
								continue;
							}
							if (!stdout.isTTY) {
								stdout.write(bytes);
							} else if (text !== "") {
								stdout(text.replace(/\r?\n$/, ""));
							}
							if (response.ok && text !== "") {
								yield bodyValue(text);
							}
						}
						return undefined;
					}
					// Under --json, every page body is in the result, as one array.
					if (flags.paginate && json) {
						return await Array.fromAsync(bodies());
					}
					let result: JsonValue | undefined;
					for await (const value of bodies()) {
						result = value;
					}
					return result;
				}),
	);
}

/** One response of `api <path>` with its body. */
interface Page {
	readonly response: Response;
	readonly bytes: Uint8Array;
}

/** `path` up to its query or fragment, which may hold a credential such as an `-F` field. */
function withoutQuery(path: string): string {
	return path.replace(/[?#][\s\S]*$/, "");
}

/** The body as text, or `undefined` when it is not valid UTF-8. */
function bodyText(bytes: Uint8Array): string | undefined {
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return undefined;
	}
}

/**
 * A body as JSON data: parsed when it is JSON (numbers as doubles), the text itself otherwise, also
 * when it holds a number beyond a double.
 */
function bodyValue(text: string): JsonValue {
	try {
		// The walk too: a body nested deeper than it can recurse is returned as its text.
		return jsonData(parseJsonText(text));
	} catch {
		return text;
	}
}

/**
 * `value` with every `-0` as `0`: json() rejects `-0`, which JSON text such as `-0.0` parses to.
 * Throws for a number beyond a double, which `1e309` parses to as `Infinity` and no JSON holds. A
 * copy, not a reviver, which made parsing a large body several times slower.
 */
function jsonData(value: JsonValue): JsonValue {
	if (typeof value === "number") {
		if (!Number.isFinite(value)) {
			throw new RangeError("Not a finite number");
		}
		return Object.is(value, -0) ? 0 : value;
	}
	if (typeof value !== "object" || value === null) {
		return value;
	}
	if (isJsonObject(value)) {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonData(item)]));
	}
	return value.map(jsonData);
}

/** A page body as one NDJSON line: JSON compacted, any other text (even empty) as a JSON string. */
function compactJson(text: string): string {
	try {
		JSON.parse(text);
	} catch {
		return JSON.stringify(text);
	}
	// Drops whitespace outside strings instead of re-serializing, which would round numbers to doubles.
	return text.replaceAll(/"(?:[^"\\]|\\.)*"|\s+/g, (token) => (token[0] === '"' ? token : ""));
}
