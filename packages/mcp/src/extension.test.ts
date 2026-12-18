import { parseJsonText } from "@crustjs/utils/json";
import { execute, Crust, defineCommand } from "crustjs";
import { json } from "crustjs/extensions";
import { describe, expect, it, vi } from "vite-plus/test";

import { jsonObject } from "../tests/helpers.ts";
import {
	currentLaunch,
	MCP_CLIENTS,
	mcp,
	renderClaudeAddCommand,
	renderClientConfig,
	resolveLaunch,
} from "./extension.ts";

const app = new Crust("demo", { version: "2.0.0" })
	.add(defineCommand("deploy", (c) => c.action(() => "deployed")))
	.add(defineCommand("wipe", { mcp: false }, (c) => c.action(() => "gone")))
	.extend(mcp());

async function capture(argv: Array<string>) {
	const stdout: Array<string> = [];
	const stderr: Array<string> = [];
	const exitCode = await execute(app, {
		argv,
		io: {
			stdout: { write: (chunk) => void stdout.push(String(chunk).replace(/\n$/, "")) },
			stderr: { write: (chunk) => void stderr.push(String(chunk).replace(/\n$/, "")) },
		},
	});
	return { exitCode, stdout, stderr };
}

describe("mcp", () => {
	it("prints parseable client JSON on stdout and Claude's one-liner on stderr", async () => {
		const claude = await capture(["mcp", "config"]);
		expect(claude.exitCode).toBe(0);
		expect(claude.stdout).toEqual([
			renderClientConfig(
				"claude",
				"demo",
				resolveLaunch(process.execPath, process.argv[1], false, process.execArgv),
			),
		]);
		expect(claude.stderr).toEqual([expect.stringMatching(/^Or run: claude mcp add demo -- /)]);

		const vscode = await capture(["mcp", "config", "--client", "vscode"]);
		expect(
			Object.keys(jsonObject(parseJsonText(vscode.stdout.join("")), "the VS Code config")),
		).toEqual(["servers"]);
		expect(vscode.stderr).toEqual([]);
	});

	it("returns the client JSON, so --json prints it as one JSON string", async () => {
		const withJson = new Crust("demo").extend(json(), mcp());
		let stdout = "";
		let stderr = "";
		const exitCode = await execute(withJson, {
			argv: ["mcp", "config", "--client", "vscode", "--json"],
			io: {
				stdout: { write: (chunk) => void (stdout += String(chunk)) },
				stderr: { write: (chunk) => void (stderr += String(chunk)) },
			},
		});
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
		const custom = new Crust("custom").extend(mcp({ launch }));
		const stdout: Array<string> = [];
		const stderr: Array<string> = [];
		expect(
			await execute(custom, {
				argv: ["mcp", "config"],
				io: {
					stdout: { write: (chunk) => void stdout.push(String(chunk).replace(/\n$/, "")) },
					stderr: { write: (chunk) => void stderr.push(String(chunk).replace(/\n$/, "")) },
				},
			}),
		).toBe(0);
		expect(stdout).toEqual([renderClientConfig("claude", "custom", launch)]);
		expect(stderr).toEqual([`Or run: ${renderClaudeAddCommand("custom", launch)}`]);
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

	it.each([...MCP_CLIENTS])("renders %s", (client) => {
		const parsed = JSON.parse(renderClientConfig(client, "demo", launch));
		const entry = { type: "stdio", command: "/usr/bin/bun", args: ["/proj/src/cli.ts", "mcp"] };
		expect(parsed).toEqual(
			client === "vscode" ? { servers: { demo: entry } } : { mcpServers: { demo: entry } },
		);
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
