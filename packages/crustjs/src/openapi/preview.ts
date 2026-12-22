import { isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import type { StandardJSONSchema } from "@crustjs/utils/schema";

import type { ExtensionContext } from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { CommandDefinition } from "../command/crust.ts";
import type { CommandShape } from "../command/typed-run.ts";
// `api preview`: the request a generated command or a request path would send, without sending it.
import { CrustError } from "../errors.ts";
import { declareResult } from "../parsing/schema.ts";
import type { NoKeys } from "../types.ts";
import { createApiCommand, passThroughRequest, requestFlags } from "./api-command.ts";
import type { ApiCommandDefinition, ApiRequestFlags, SpecDocument } from "./api-command.ts";
import { baseOriginUrl, CREDENTIAL_HEADERS } from "./client.ts";
import { operationRequest } from "./commands.ts";
import type { GenerateOptions } from "./commands.ts";
import type { CommandPlan } from "./lint.ts";
import { isJsonMediaType } from "./operations.ts";
import { encode } from "./request.ts";
import type { OperationRequest } from "./request.ts";

/**
 * What `api preview` returns: the request as it would be sent, without the credentials the client
 * adds. Of the headers given on the command line, only `Authorization`, `Cookie` and
 * `Proxy-Authorization` are `<redacted>`, not the names `.auth()` returns; a bound value is the
 * placeholder `{name}`, its name listed in `bound`.
 */
export interface ApiPreview {
	readonly method: string;
	/** The absolute URL with its query. */
	readonly url: string;
	/** By lower-case name. */
	readonly headers: Readonly<Record<string, string>>;
	/** `json` for a JSON body, `bytes` for any other (as text), `none` without one. */
	readonly bodyKind: "json" | "bytes" | "none";
	/** The JSON body as data, any other as text, or `null` without one. */
	readonly body: JsonValue;
	/** The parameters and body fields `bind` would fill, when there are any. */
	readonly bound?: ReadonlyArray<string>;
}

/** A generated command's request, as its Extension built it for this invocation's `api preview`. */
interface GeneratedPreview {
	readonly request: OperationRequest;
	readonly bound: ReadonlyArray<string>;
}

/** `api <path>`'s `--paginate`, which a preview takes to show the first page's request. */
const paginateFlag = {
	paginate: {
		type: "boolean",
		description: "Preview the first request of --paginate",
	},
} as const;

// A preview reads no file or stdin, so its help offers neither `@file` nor `-`.
const bodyFlag = { type: "string", description: "Request body, inline" } as const;
type PreviewFlags = Omit<ApiRequestFlags, "body"> & {
	readonly body: typeof bodyFlag;
} & typeof paginateFlag;

const targetArg = {
	name: "target",
	type: "string",
	variadic: true,
	required: true,
	description: "A generated command's path, or a request path below the API base URL, e.g. /users",
} as const;

const argvArg = {
	name: "argv",
	type: "string",
	variadic: "afterDoubleDash",
	description: "The generated command's arguments and flags, after --",
} as const;

// A declaration, not a validator: TypeScript checks that the action returns an ApiPreview.
const previewSchema: StandardJSONSchema<ApiPreview> = /* @__PURE__ */ declareResult({
	type: "object",
	properties: {
		method: { type: "string" },
		url: { type: "string" },
		headers: { type: "object", additionalProperties: { type: "string" } },
		bodyKind: { enum: ["json", "bytes", "none"] },
		body: {},
		bound: { type: "array", items: { type: "string" } },
	},
	required: ["method", "url", "headers", "bodyKind", "body"],
});

/** The shape of `api preview`, a child of the `api` command's. */
export type PreviewShape = CommandShape<
	readonly [typeof targetArg, typeof argvArg],
	PreviewFlags,
	NoKeys,
	ApiPreview,
	NoKeys,
	undefined
>;

/** The `api preview` command, spelled out because `defineApi()` needs a declared type. */
export type PreviewCommandDefinition = CommandDefinition<"preview", readonly [], PreviewShape>;

/** The raw command and its preview hook, loaded only when the app imports `apiCommand`. */
export function createRawCommand(
	{ baseUrl, client, paginate }: Pick<GenerateOptions, "baseUrl" | "client" | "paginate">,
	document: () => SpecDocument,
	unavailable: () => ReadonlyMap<string, string>,
): {
	readonly command: ApiCommandDefinition;
	readonly register: NonNullable<GenerateOptions["register"]>;
	readonly preRun: (ctx: ExtensionContext) => Promise<void>;
} {
	// Parsing materializes the target. Only a generated operation registers its plan, keyed by
	// canonical names below this service, shared by all of this service's placements.
	const plans = new Map<string, { plan: CommandPlan; spec: SpecDocument }>();
	// Each invocation gets its own target array, even when callers share an AbortSignal.
	const generated = new WeakMap<ReadonlyArray<string>, GeneratedPreview>();
	return {
		command: createApiCommand(client, async () => document(), {
			baseUrl,
			paginate,
			unavailable,
			preview: createPreviewCommand({ baseUrl, paginates: paginate !== undefined, generated }),
		}),
		register(group, name, plan, spec) {
			plans.set(group === "" ? name : `${group} ${name}`, { plan, spec });
		},
		async preRun(ctx) {
			const { path } = ctx.scope;
			if (
				ctx.commandPath.length !== path.length + 2 ||
				ctx.commandPath[path.length] !== "api" ||
				ctx.commandPath[path.length + 1] !== "preview"
			) {
				return;
			}
			const { target, argv } = ctx.input.args;
			// A raw path is previewed by the command itself. Input has not been validated yet.
			if (!isStringArray(target) || target[0] === undefined || target[0].startsWith("/")) {
				return;
			}
			const parsed = await ctx.parseCommandArgv(
				[...path, ...target],
				isStringArray(argv) ? argv : [],
			);
			const found = plans.get(parsed.path.slice(path.length).join(" "));
			if (found === undefined) {
				throw new CrustError(
					"PARSE",
					`api preview: "${target.join(" ")}" is not a command generated from the OpenAPI spec`,
					{ argument: "target" },
				);
			}
			// A binding is never called: show its placeholder instead.
			const bound: Array<string> = [];
			const request = await operationRequest(
				found.spec,
				found.plan,
				{ arg: parsed.args, flag: parsed.flags },
				(name) => {
					bound.push(name);
					return `{${name}}`;
				},
			);
			generated.set(target, { request, bound });
		},
	};
}

/**
 * The `api preview` command, which sets up no Context: a request path is built here, with the
 * `api` command's flags; a generated command's request is the one its Extension's `preRun` put in
 * `generated` for this invocation's `target`.
 */
function createPreviewCommand({
	baseUrl,
	paginates,
	generated,
}: {
	readonly baseUrl: string;
	/** Whether `defineApi` has a `paginate`, without which `--paginate` fails as for `api <path>`. */
	readonly paginates: boolean;
	readonly generated: WeakMap<ReadonlyArray<string>, GeneratedPreview>;
}): PreviewCommandDefinition {
	// Keep the spreads out of client-only bundles.
	const previewFlags: PreviewFlags = { ...requestFlags, body: bodyFlag, ...paginateFlag };
	return defineCommand("preview", {
		description:
			"Print the request a generated command or a request path would send, without sending it",
	})
		.args(targetArg, argvArg)
		.flags(previewFlags)
		.result(previewSchema)
		.action(async ({ args, flags, signal }) => {
			const found = generated.get(args.target);
			let preview: ApiPreview;
			if (found !== undefined) {
				const [given] =
					Object.entries(flags).find(
						([name, value]) => value !== undefined && Object.hasOwn(previewFlags, name),
					) ?? [];
				if (given !== undefined) {
					throw new CrustError(
						"PARSE",
						`api preview: --${given} is for a request path; put the command's own flags after --`,
						{ flag: given },
					);
				}
				const { request } = found;
				// A bound value is its placeholder, encoded in the URL as any value is.
				const url = found.bound.reduce(
					(href, name) => href.replaceAll(encode(`{${name}}`), `{${name}}`),
					baseOriginUrl(baseUrl, request.path).href,
				);
				preview = previewOf(request.init.method, url, request.init.headers, request.init.body);
				if (found.bound.length > 0) {
					preview = { ...preview, bound: found.bound };
				}
			} else {
				const [path, ...rest] = args.target;
				if (rest.length > 0 || (args.argv ?? []).length > 0) {
					throw new CrustError(
						"PARSE",
						`api preview: "${args.target.join(" ")}" is neither one request path nor a generated command`,
						{ argument: "target" },
					);
				}
				if (flags.paginate && !paginates) {
					throw new Error("--paginate: this CLI does not configure pagination");
				}
				const request = await passThroughRequest(baseUrl, path, flags, signal, previewBody);
				preview = previewOf(request.method, request.url.href, request.headers, request.body);
			}
			return preview;
		})
		.print((preview) => JSON.stringify(preview, null, 2));
}

/**
 * `--body` for a preview: inline text only. A file or stdin is read only when the request is sent,
 * so a caller allowed to preview, such as an MCP client, cannot read the host's files with it.
 */
async function previewBody(value: string): Promise<string> {
	if (value === "-" || value.startsWith("@")) {
		throw new CrustError(
			"PARSE",
			"api preview: --body reads no file or stdin; pass the body inline",
			{ flag: "body" },
		);
	}
	return value;
}

/** The preview of a request, with credential headers redacted. */
function previewOf(
	method: string,
	url: string,
	headers: Headers,
	body: RequestInit["body"],
): ApiPreview {
	const shown = Object.fromEntries(
		[...headers].map(([name, value]) => [
			name,
			CREDENTIAL_HEADERS.includes(name) ? "<redacted>" : value,
		]),
	);
	if (typeof body !== "string") {
		return { method, url, headers: shown, bodyKind: "none", body: null };
	}
	const type = headers.get("content-type");
	if (type !== null && isJsonMediaType(type)) {
		try {
			return { method, url, headers: shown, bodyKind: "json", body: parseJsonText(body) };
		} catch {
			// Sent as the text it is.
		}
	}
	return { method, url, headers: shown, bodyKind: "bytes", body };
}
