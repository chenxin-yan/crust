import { errorCode, isJsonObject, stringifyJsonValue } from "@crustjs/utils/json";
// Type-only: the SDK loads inside the server functions, so CLIs pay for it only when `mcp` runs.
import type { CallToolResult, Server, ServerContext, Tool } from "@modelcontextprotocol/server";
import { snapshot as snapshotApp, run as runApp, CrustError } from "crustjs";
import type {
	AnyCrust,
	CommandSnapshot,
	CommandValues,
	InvocationOptions,
	RunOutcome,
} from "crustjs";
import { parseCommandInput } from "crustjs/tooling";
import type { RunInputPayload } from "crustjs/tooling";

import { toolEntriesFromSnapshot } from "./tools.ts";
import type { McpTool, McpToolsOptions, ToolEntry } from "./tools.ts";

/** Server `version` when the root command declares none; the SDK requires one. */
export const DEFAULT_SERVER_VERSION = "0.0.0";

/** Leads an error result when a tool with an `outputSchema` produced only captured stdout. */
const OUTPUT_SCHEMA_UNMET =
	"The command finished without a JSON result for this tool's outputSchema; its stdout follows";

function text(value: string): CallToolResult {
	return { content: [{ type: "text", text: value }] };
}

type FailedOutcome = Extract<RunOutcome<unknown>, { status: "failed" }>;

/**
 * `CrustError`, and any error with an identifier-like string `code` (`errorCode`), renders as
 * `<code>: <message>`; other errors as `<name>: <message>`; thrown non-errors via `String()`.
 */
function failureText({ error }: FailedOutcome): string {
	if (error instanceof CrustError) {
		return `${error.code}: ${error.message}`;
	}
	if (error instanceof Error) {
		return `${errorCode(error) ?? error.name}: ${error.message}`;
	}
	return String(error);
}

/**
 * Convert a captured outcome into a tool result.
 *
 * A JSON-faithful `completed` result becomes `structuredContent` (plain objects
 * as themselves, other JSON values wrapped as `{ result }`) plus a text block
 * holding the value's JSON. Any other `completed` result, and every `handled`
 * outcome, returns the captured stdout as text. A non-zero `exitCode` sets
 * `isError`: every `failed` outcome, and a `completed` one whose action set
 * `exitCode(n)`, with its content unchanged. Non-empty captured stderr
 * (warnings, next steps) follows as one more text block, whatever the status.
 */
export function toolResultFromOutcome(outcome: RunOutcome<unknown>): CallToolResult {
	const result = resultFromOutcome(outcome);
	return {
		...result,
		...(outcome.stderr && {
			content: [...result.content, { type: "text", text: outcome.stderr }],
		}),
		...(outcome.exitCode !== 0 && { isError: true }),
	};
}

function resultFromOutcome(outcome: RunOutcome<unknown>): CallToolResult {
	switch (outcome.status) {
		case "completed": {
			try {
				// The copy is all the transport sees, so action getters run exactly once.
				// A `-0` throws, which takes the stdout fallback below.
				const { value: result, text: json } = stringifyJsonValue(outcome.result, 2);
				return {
					content: [{ type: "text", text: json }],
					structuredContent: isJsonObject(result) ? result : { result },
				};
			} catch {
				// Non-JSON results and throwing getters keep the stdout fallback.
			}
			return text(outcome.stdout);
		}
		case "handled":
			return text(outcome.stdout);
		default:
			// `failureText` takes only a failed outcome, so a new status fails to compile here.
			return text(failureText(outcome));
	}
}

/** Runs a command of the served application: an action's `runCommand`, or `run()`. */
type RunCommand = (
	path: ReadonlyArray<string>,
	input?: RunInputPayload,
	options?: InvocationOptions,
) => Promise<RunOutcome<unknown>>;

/** `run()` as a {@link RunCommand}. */
function runOf(app: AnyCrust): RunCommand {
	return (path, input, options) => runApp(app, path, input, options);
}

function listedTool({ path: _path, ...tool }: McpTool): Tool {
	// Replacing `inputSchema` in the spread keeps the key where it was.
	return {
		...tool,
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the SDK declares mutable JSON arrays in tool input properties; these schemas can contain readonly arrays at any depth, and listing a tool does not mutate them.
		inputSchema: tool.inputSchema as Tool["inputSchema"],
	};
}

async function callCommandTool(
	run: RunCommand,
	[tool, command]: ToolEntry,
	values: CommandValues,
	ctx: ServerContext,
): Promise<CallToolResult> {
	let input: RunInputPayload;
	try {
		input = parseCommandInput(command, values);
	} catch (error) {
		// Input shaping failures (bad URL, non-JSON value) surface like action failures.
		return toolResultFromOutcome({ status: "failed", error, exitCode: 2, stdout: "", stderr: "" });
	}
	const { signal, notify, _meta: meta } = ctx.mcpReq;
	const progressToken = meta?.progressToken;
	let progress = 0;
	const onEvent =
		progressToken === undefined
			? undefined
			: (event: unknown) => {
					progress++;
					const message = typeof event === "string" ? { message: event } : {};
					notify({
						method: "notifications/progress",
						params: { progressToken, progress, ...message },
					}).catch(() => {
						// A lost progress notification must not fail the tool call.
					});
				};
	const result = toolResultFromOutcome(
		await run(tool.path, input, onEvent === undefined ? { signal } : { signal, onEvent }),
	);
	// MCP requires structuredContent from a tool with an outputSchema unless isError is set.
	if (tool.outputSchema === undefined || result.structuredContent || result.isError) {
		return result;
	}
	return {
		content: [{ type: "text", text: OUTPUT_SCHEMA_UNMET }, ...result.content],
		isError: true,
	};
}

/** Prepares the tools once; each call of the result builds a new server for them. */
async function serverFactory(
	snapshot: CommandSnapshot,
	run: RunCommand,
	options: McpToolsOptions,
	// oxlint-disable-next-line typescript/no-deprecated -- Low-level `Server` registers raw JSON Schema tool handlers directly instead of `McpServer`'s Zod wrapper.
): Promise<() => Server> {
	const entries = toolEntriesFromSnapshot(snapshot, options);
	const tools = entries.map(([tool]) => listedTool(tool));
	const byName = new Map(entries.map((entry) => [entry[0].name, entry]));
	const { ProtocolError, ProtocolErrorCode, Server } = await import("@modelcontextprotocol/server");
	return () => {
		const server = new Server(
			{ name: snapshot.meta.name, version: snapshot.meta.version ?? DEFAULT_SERVER_VERSION },
			{ capabilities: { tools: {} } },
		);
		server.setRequestHandler("tools/list", () => ({ tools }));
		server.setRequestHandler("tools/call", ({ params }, ctx) => {
			const entry = byName.get(params.name);
			if (!entry) {
				throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Tool ${params.name} not found`);
			}
			return callCommandTool(run, entry, params.arguments ?? {}, ctx);
		});
		return server;
	};
}

/**
 * Build an MCP server whose tools are the application's commands.
 *
 * Tools come from `snapshot(app)` via
 * {@link https://crustjs.com/docs/modules/mcp#toolsfromsnapshotsnapshot-options | toolsFromSnapshot} (Extension
 * commands only when `include` names them); each call runs `run(app, path, input)` with its
 * own captured stdout/stderr, so concurrent calls never share state and never
 * write to the process's stdout. The server is named after the root command,
 * with its `version` or {@link DEFAULT_SERVER_VERSION}. When a call carries a
 * `progressToken`, each event an async generator action yields sends a
 * `notifications/progress` with a running `progress` count and, for string
 * events, the string as `message`; failed sends are ignored. A tool with an
 * `outputSchema` whose call yields only captured stdout returns `isError`,
 * since MCP requires its `structuredContent` otherwise.
 *
 * Connected to a transport, the server speaks MCP 2025-11-25 and earlier;
 * {@link serveStdio} also serves 2026-07-28.
 *
 * @throws when the snapshot cannot be prepared or the tool manifest is invalid
 */
export async function createMcpServer(
	app: AnyCrust,
	options: McpToolsOptions = {},
	// oxlint-disable-next-line typescript/no-deprecated -- Low-level `Server` registers raw JSON Schema tool handlers directly instead of `McpServer`'s Zod wrapper.
): Promise<Server> {
	return (await serverFactory(await snapshotApp(app), runOf(app), options))();
}

/**
 * Serve the application's commands as {@link createMcpServer} does, over
 * stdio, and resolve once the client disconnects. The client's opening
 * exchange picks the protocol: MCP 2026-07-28, or the `initialize` handshake
 * of 2025-11-25 and earlier. The transport owns stdout for protocol frames;
 * nothing else in the process may write to it.
 *
 * @throws before serving, when the snapshot cannot be prepared or the tool manifest is invalid
 */
export async function serveStdio(app: AnyCrust, options: McpToolsOptions = {}): Promise<void> {
	await serveFromSnapshot(await snapshotApp(app), runOf(app), options);
}

/**
 * {@link serveStdio} for the tree `snapshot` describes, running each call through `run`: what `mcp` runs.
 * An abort of `signal` closes the server, as a client hang-up does.
 */
export async function serveFromSnapshot(
	snapshot: CommandSnapshot,
	run: RunCommand,
	options: McpToolsOptions,
	signal?: AbortSignal,
): Promise<void> {
	const createServer = await serverFactory(snapshot, run, options);
	const { StdioServerTransport, serveStdio: serve } =
		await import("@modelcontextprotocol/server/stdio");
	const transport = new StdioServerTransport();
	// The SDK builds a server for the protocol the client opens with, and none before its first message.
	const handle = serve(createServer, { transport });
	const close = () => void handle.close();
	signal?.addEventListener("abort", close, { once: true });
	if (signal?.aborted) {
		close();
	}
	await new Promise<void>((resolve) => {
		// So only the transport sees every hang-up.
		const teardown = transport.onclose;
		// oxlint-disable-next-line unicorn/prefer-add-event-listener -- Transport exposes only the `onclose` property.
		transport.onclose = () => {
			teardown?.();
			resolve();
		};
	});
	signal?.removeEventListener("abort", close);
}
