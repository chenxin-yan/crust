import { isCompiledExecutable } from "@crustjs/utils/artifacts";
import { shellQuote } from "@crustjs/utils/process";
import type { StandardJSONSchema } from "@crustjs/utils/schema";
import { runCommand, declareResult, defineCommand, defineExtension } from "crustjs";
import type {
	AnyCommandDefinition,
	CommandDefinition,
	CommandShape,
	NamedRootExtension,
	NoKeys,
} from "crustjs";

import { serveFromSnapshot } from "./server.ts";
import type { McpToolAnnotations, McpToolsOptions } from "./tools.ts";

const MCP = "crust:mcp";
const DEFAULT_COMMAND_NAME = "mcp";

declare module "crustjs" {
	interface CommandExtras {
		/**
		 * Read only by `mcp()`: `false` keeps the command and everything under it out of the MCP
		 * tools; an object's hints become the tool's `annotations`.
		 */
		mcp?: false | McpToolAnnotations | undefined;
	}
}

export const MCP_CLIENTS = ["claude", "cursor", "vscode"] as const;
export type McpClient = (typeof MCP_CLIENTS)[number];

export interface McpExtensionOptions extends McpToolsOptions {
	/**
	 * Name of the stdio server command. A literal keeps the command tree type-checked;
	 * a dynamic or possibly absent name leaves it open.
	 *
	 * @default "mcp"
	 */
	readonly commandName?: string | undefined;
	/** Explicit client launch, including the server command name. Used as supplied. */
	readonly launch?: McpLaunch | undefined;
}

/** How an MCP client starts this CLI: the executable plus all arguments, including the server command name. */
export interface McpLaunch {
	readonly command: string;
	readonly args: ReadonlyArray<string>;
}

/**
 * Compiled executables (`bun build --compile`, Node SEA) are their own
 * launcher; source files and Node bundles relaunch through the runtime running
 * them, with runtime options before the entry path.
 */
export function resolveLaunch(
	execPath: string,
	entry: string | undefined,
	compiled: boolean,
	execArgv: ReadonlyArray<string> = [],
	commandName: string = DEFAULT_COMMAND_NAME,
): McpLaunch {
	return compiled || entry === undefined
		? { command: execPath, args: [commandName] }
		: { command: execPath, args: [...execArgv, entry, commandName] };
}

/** Launch identity of the current process. */
export function currentLaunch(commandName: string = DEFAULT_COMMAND_NAME): McpLaunch {
	return resolveLaunch(
		process.execPath,
		process.argv[1],
		isCompiledExecutable(),
		process.execArgv,
		commandName,
	);
}

/**
 * Client configuration snippet. Claude Code, Claude Desktop, and Cursor read
 * `mcpServers`; VS Code's `.vscode/mcp.json` reads `servers`.
 */
export function renderClientConfig(client: McpClient, name: string, launch: McpLaunch): string {
	const entry = { type: "stdio", command: launch.command, args: launch.args };
	const config =
		client === "vscode" ? { servers: { [name]: entry } } : { mcpServers: { [name]: entry } };
	return JSON.stringify(config, null, 2);
}

/** `claude mcp add <name> -- <command> <args…>` registers the server without editing config files by hand. */
export function renderClaudeAddCommand(name: string, launch: McpLaunch): string {
	return ["claude", "mcp", "add", name, "--", launch.command, ...launch.args]
		.map(shellQuote)
		.join(" ");
}

const CLIENT_FLAG_DESCRIPTION = "Client whose configuration format to print";

const TEXT_JSON_SCHEMA = { type: "string" };

/**
 * `mcp config` returns the snippet it prints, so `--json` prints it once, as a JSON string. A
 * declaration, not a validator: TypeScript checks that the action returns text.
 */
const textOutput: StandardJSONSchema<string> = /* @__PURE__ */ declareResult(TEXT_JSON_SCHEMA);

/** Flags of `mcp config`. */
type McpConfigFlags = {
	readonly client: {
		readonly type: "string";
		readonly choices: typeof MCP_CLIENTS;
		readonly default: "claude";
		readonly description: typeof CLIENT_FLAG_DESCRIPTION;
	};
};

/**
 * The contributed `mcp` command, spelled out because the exported factory needs
 * a declared type: a closed name keeps the host's command tree precise after
 * `.extend()`, unlike an open `CommandDefinition[]` contribution.
 */
type McpCommandDefinition<Name extends string = typeof DEFAULT_COMMAND_NAME> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<
		[],
		NoKeys,
		{ config: CommandShape<[], McpConfigFlags, NoKeys, string, NoKeys> },
		void,
		NoKeys
	>
>;

const mcpBase = /* @__PURE__ */ (() =>
	defineExtension(MCP, { scope: "root" }).owns({ commands: { mcp: true } }))();

type McpHandle<
	Commands extends ReadonlyArray<AnyCommandDefinition> = ReadonlyArray<AnyCommandDefinition>,
> = NamedRootExtension<typeof MCP, Commands, NoKeys, never, "commands:mcp">;

// Overload the function directly: `.factory()` would erase the literal command name.
function registerMcp(
	options?: McpExtensionOptions & { commandName?: undefined },
): McpHandle<readonly [McpCommandDefinition]>;
function registerMcp<const Name extends string>(
	options: McpExtensionOptions & { commandName: Name },
): string extends Name ? McpHandle : McpHandle<readonly [McpCommandDefinition<Name>]>;
function registerMcp(options?: McpExtensionOptions): McpHandle;
function registerMcp(
	options: McpExtensionOptions = {},
): McpHandle<readonly [McpCommandDefinition<string>]> {
	const commandName = options.commandName ?? DEFAULT_COMMAND_NAME;
	return mcpBase.add(
		defineCommand(commandName, {
			description: "Serve this CLI's commands as MCP tools over stdio",
			mcp: false,
		})
			.add(
				defineCommand("config", {
					description: "Print the MCP client configuration for this CLI",
				})
					.flags({
						client: {
							type: "string",
							choices: MCP_CLIENTS,
							default: "claude",
							description: CLIENT_FLAG_DESCRIPTION,
						},
					})
					.result(textOutput)
					.action((context) => {
						const name = context.rootCommand.meta.name;
						const launch = options.launch ?? currentLaunch(commandName);
						const client = context.flags.client;
						const config = renderClientConfig(client, name, launch);
						if (client === "claude") {
							context.stderr(`Or run: ${renderClaudeAddCommand(name, launch)}`);
						}
						return config;
					})
					.print((config) => config),
			)
			.action(async (context) => {
				await serveFromSnapshot(
					context.rootCommand,
					(path, input, runOptions) => runCommand(context, path, input, runOptions),
					options,
					context.signal,
				);
			}),
	);
}

/**
 * Adds `mcp` (renamed with `commandName`) to serve the application's commands as MCP tools
 * over stdio. Its `config` subcommand prints a client configuration snippet. Owns the `mcp`
 * key on command metadata.
 */
export const mcp: typeof registerMcp & { readonly id: typeof MCP } = /* @__PURE__ */ Object.assign(
	registerMcp,
	{ id: MCP } as const,
);
