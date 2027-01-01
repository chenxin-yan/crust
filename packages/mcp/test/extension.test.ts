import { parseJsonText } from "@crustjs/utils/json";
import { defineCommand } from "crustjs";
import { json } from "crustjs/extensions";
import { captureExecute } from "crustjs/testing";
import { describe, expect, it, vi } from "vite-plus/test";

import {
	currentLaunch,
	MCP_CLIENTS,
	mcp,
	renderClaudeAddCommand,
	renderClientConfig,
	resolveLaunch,
} from "../src/extension.ts";

describe("mcp", () => {
	it("prints parseable client JSON on stdout and Claude's one-liner on stderr", async () => {
		const app = defineCommand("demo").extend(mcp());
		const claude = await captureExecute(app, ["mcp", "config"], { raw: true });
		const entry = process.argv[1];
		const demo = {
			type: "stdio",
			command: process.execPath,
			args: entry === undefined ? ["mcp"] : [...process.execArgv, entry, "mcp"],
		};
		expect(claude.exitCode).toBe(0);
		expect(claude.stdout).toBe(`${JSON.stringify({ mcpServers: { demo } }, null, 2)}\n`);
		expect(claude.stderr).toMatch(/^Or run: claude mcp add demo -- .+\n$/);

		const vscode = await captureExecute(app, ["mcp", "config", "--client", "vscode"], {
			raw: true,
		});
		expect(vscode.exitCode).toBe(0);
		expect(parseJsonText(vscode.stdout)).toEqual({ servers: { demo } });
		expect(vscode.stderr).toBe("");
	});

	it("uses the renamed server in client config without renaming Claude's mcp command", async () => {
		const app = defineCommand("demo").extend(mcp({ commandName: "serve-mcp" }));
		expect(mcp.id).toBe("crust:mcp");
		const { exitCode, stdout, stderr } = await captureExecute(app, ["serve-mcp", "config"], {
			raw: true,
		});
		expect(exitCode).toBe(0);
		const entry = process.argv[1];
		expect(parseJsonText(stdout)).toHaveProperty(
			"mcpServers.demo.args",
			entry === undefined ? ["serve-mcp"] : [...process.execArgv, entry, "serve-mcp"],
		);
		expect(stderr).toMatch(/^Or run: claude mcp add demo -- .+ serve-mcp\n$/);
	});

	it("returns the client JSON, so --json prints it as one JSON string", async () => {
		const withJson = defineCommand("demo").extend(json(), mcp());
		const { exitCode, stdout, stderr } = await captureExecute(
			withJson,
			["mcp", "config", "--client", "vscode", "--json"],
			{ raw: true },
		);
		expect(exitCode).toBe(0);
		const printed = parseJsonText(stdout);
		if (typeof printed !== "string") {
			throw new Error("Expected --json to print one JSON string");
		}
		expect(parseJsonText(printed)).toHaveProperty("servers.demo.type", "stdio");
		expect(stderr).toBe("");
	});

	it("uses an explicit launch for both client JSON and the Claude command", async () => {
		const launch = {
			command: "/usr/bin/node",
			args: ["--env-file=/proj/.env", "/proj/cli.ts", "mcp"],
		};
		const custom = defineCommand("custom").extend(mcp({ commandName: "serve-mcp", launch }));
		const { exitCode, stdout, stderr } = await captureExecute(custom, ["serve-mcp", "config"], {
			raw: true,
		});
		expect(exitCode).toBe(0);
		const config = { mcpServers: { custom: { type: "stdio", ...launch } } };
		expect(stdout).toBe(`${JSON.stringify(config, null, 2)}\n`);
		expect(stderr).toBe(
			"Or run: claude mcp add custom -- /usr/bin/node --env-file=/proj/.env /proj/cli.ts mcp\n",
		);
	});
});

describe("currentLaunch", () => {
	it("launches a Node single executable application directly", () => {
		const original = process.getBuiltinModule.bind(process);
		const getBuiltinModule = vi
			.spyOn(process, "getBuiltinModule")
			.mockImplementation((id: string) =>
				id === "node:sea" ? { isSea: () => true } : original(id),
			);
		try {
			expect(currentLaunch()).toEqual({ command: process.execPath, args: ["mcp"] });
			expect(currentLaunch("serve-mcp")).toEqual({
				command: process.execPath,
				args: ["serve-mcp"],
			});
		} finally {
			getBuiltinModule.mockRestore();
		}
	});
});

describe("resolveLaunch", () => {
	it("relaunches source entries through the runtime and compiled binaries directly", () => {
		expect(resolveLaunch("/usr/bin/bun", "/proj/src/cli.ts", false)).toEqual({
			command: "/usr/bin/bun",
			args: ["/proj/src/cli.ts", "mcp"],
		});
		expect(resolveLaunch("/opt/demo/demo", "/$bunfs/root/demo", true)).toEqual({
			command: "/opt/demo/demo",
			args: ["mcp"],
		});
		expect(resolveLaunch("/opt/demo/demo", undefined, false)).toEqual({
			command: "/opt/demo/demo",
			args: ["mcp"],
		});
	});

	it("preserves runtime options only for source entries", () => {
		const execArgv = ["--import", "/proj/required preload.mjs"];
		expect(resolveLaunch("/usr/bin/node", "/proj/cli.ts", false, execArgv)).toEqual({
			command: "/usr/bin/node",
			args: [...execArgv, "/proj/cli.ts", "mcp"],
		});
		expect(resolveLaunch("/opt/demo", "/$bunfs/root/demo", true, execArgv)).toEqual({
			command: "/opt/demo",
			args: ["mcp"],
		});
	});
});

describe("renderClientConfig", () => {
	const launch = { command: "/usr/bin/bun", args: ["/proj/src/cli.ts", "mcp"] };

	it("renders each client's configuration key", () => {
		const configs = Object.fromEntries(
			MCP_CLIENTS.map((client) => [
				client,
				parseJsonText(renderClientConfig(client, "demo", launch)),
			]),
		);
		const demo = { type: "stdio", command: "/usr/bin/bun", args: ["/proj/src/cli.ts", "mcp"] };
		expect(configs).toEqual({
			claude: { mcpServers: { demo } },
			cursor: { mcpServers: { demo } },
			vscode: { servers: { demo } },
		});
	});

	it("quotes shell-unsafe launch tokens in the claude one-liner", () => {
		expect(renderClaudeAddCommand("demo", launch)).toBe(
			"claude mcp add demo -- /usr/bin/bun /proj/src/cli.ts mcp",
		);
		expect(
			renderClaudeAddCommand("demo", {
				command: "/Applications/My App/bin",
				args: ["it's", "mcp"],
			}),
		).toBe(String.raw`claude mcp add demo -- '/Applications/My App/bin' 'it'\''s' mcp`);
	});
});
