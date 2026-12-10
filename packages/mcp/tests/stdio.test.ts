import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { McpLaunch } from "../src/index.ts";
import { defined, jsonObject } from "./helpers.ts";

const fixture = new URL("./fixtures/cli.ts", import.meta.url).pathname;
// Source mode runs the fixture on Bun, so its config names Bun's own executable.
const bunExecPath = spawnSync("bun", ["--print", "process.execPath"], {
	encoding: "utf8",
	timeout: 10_000,
}).stdout.trim();
let tempDir: string;
let compiled: string;

beforeAll(async () => {
	tempDir = await mkdtemp(join(tmpdir(), "crust-mcp-"));
	compiled = join(tempDir, "demo");
	const build = spawnSync("bun", ["build", "--compile", fixture, "--outfile", compiled], {
		stdio: ["ignore", "ignore", "pipe"],
		encoding: "utf8",
		timeout: 60_000,
	});
	if (build.status !== 0) {
		throw new Error(`bun build --compile exited with ${build.status}: ${build.stderr}`);
	}
}, 60_000);

afterAll(async () => {
	await rm(tempDir, { recursive: true, force: true });
});

async function configOf(command: string, args: Array<string>) {
	const {
		stdout,
		stderr,
		status: exitCode,
	} = spawnSync(command, [...args, "mcp", "config"], { encoding: "utf8", timeout: 5000 });
	expect(exitCode).toBe(0);
	const { mcpServers } = jsonObject(parseJsonText(stdout), "the client config");
	const entry = jsonObject(
		jsonObject(mcpServers, "the config's mcpServers").demo,
		"the demo entry",
	);
	const { command: launchCommand, args: launchArgs } = entry;
	if (typeof launchCommand !== "string" || !isStringArray(launchArgs)) {
		throw new Error(`Expected a command and its arguments in the demo entry of ${stdout}`);
	}
	return { launch: { ...entry, command: launchCommand, args: launchArgs }, stderr };
}

const LEGACY = "2025-11-25";
const MODERN = "2026-07-28";

async function roundTrip(launch: McpLaunch, protocolVersion: typeof LEGACY | typeof MODERN) {
	const client = new Client(
		{ name: "test", version: "0.0.0" },
		// Unpinned, the client opens with the `initialize` handshake, as one that predates 2026-07-28 does.
		protocolVersion === MODERN ? { versionNegotiation: { mode: { pin: MODERN } } } : {},
	);
	const transport = new StdioClientTransport({
		command: launch.command,
		args: [...launch.args],
		// As a client config's `env` would set it.
		env: { ...process.env, DEMO_TOKEN: "s3cret" },
		stderr: "pipe",
	});
	await client.connect(transport);
	try {
		expect(client.getNegotiatedProtocolVersion()).toBe(protocolVersion);
		expect(client.getServerVersion()).toMatchObject({ name: "demo", version: "0.1.0" });
		const { tools } = await client.listTools();
		// Commands added after mcp() are served; `mcp`, `mcp config` and `login` (`mcp: false`)
		// never become tools, and jsonInput()'s `--input` is no tool input.
		expect(tools.map((tool) => tool.name)).toEqual(["greet", "whoami", "slurp"]);
		const greetTool = defined(tools[0], "the greet tool");
		const whoamiTool = defined(tools[1], "the whoami tool");
		expect(whoamiTool.annotations).toEqual({ readOnlyHint: true });
		expect(Object.keys(greetTool.inputSchema.properties ?? {})).toEqual(["name", "shout"]);
		// The env-backed flag is optional: the server's environment supplies it.
		expect(whoamiTool.inputSchema.required).toBeUndefined();
		const greet = { name: "greet", arguments: { name: "world", shout: true } };
		expect((await client.callTool(greet)).structuredContent).toEqual({
			greeting: "HELLO WORLD",
		});
		expect((await client.callTool({ name: "whoami" })).structuredContent).toEqual({
			token: "s3cret",
		});
		// Neither path reads the protocol's stdin, so the session keeps serving.
		const stdinRead = await client.callTool(
			{ name: "greet", arguments: { name: "world", input: "-" } },
			{ timeout: 2000 },
		);
		expect(stdinRead).toMatchObject({
			isError: true,
			content: [
				{
					type: "text",
					text: 'PARSE: Flag "--input" is not command input: set it on the command line',
				},
			],
		});
		const slurp = await client.callTool({ name: "slurp" }, { timeout: 2000 });
		expect(slurp.structuredContent).toEqual({ text: "" });
		expect((await client.callTool(greet, { timeout: 2000 })).structuredContent).toEqual({
			greeting: "HELLO WORLD",
		});
	} finally {
		await client.close();
	}
}

describe("stdio serving through execute()", () => {
	it("source mode: config points at the runtime plus entry, and the server round-trips", async () => {
		const { launch, stderr } = await configOf("bun", [fixture]);
		expect(launch).toEqual({ type: "stdio", command: bunExecPath, args: [fixture, "mcp"] });
		expect(stderr).toBe(`Or run: claude mcp add demo -- ${bunExecPath} ${fixture} mcp\n`);
		await roundTrip(launch, LEGACY);
		await roundTrip(launch, MODERN);
	});

	it("compiled mode: config points at the executable itself, and the server round-trips", async () => {
		const { launch } = await configOf(compiled, []);
		expect(launch).toEqual({ type: "stdio", command: compiled, args: ["mcp"] });
		await roundTrip(launch, LEGACY);
		await roundTrip(launch, MODERN);
	});

	it("serves a client that probes with server/discover, then falls back to initialize", async () => {
		const child = spawn(compiled, ["mcp"], {
			stdio: ["pipe", "pipe", "inherit"],
			timeout: 5000,
			killSignal: "SIGKILL",
		});
		const replies = createInterface({ input: child.stdout });
		const request = async (id: number, method: string, params: JsonObject) => {
			child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
			const [reply]: Array<unknown> = await once(replies, "line");
			if (typeof reply !== "string") {
				throw new Error(`Expected a line in reply to ${method}`);
			}
			return jsonObject(parseJsonText(reply), `the reply to ${method}`);
		};
		const clientInfo = { name: "test", version: "0.0.0" };
		const discovered = await request(1, "server/discover", {
			_meta: {
				"io.modelcontextprotocol/protocolVersion": MODERN,
				"io.modelcontextprotocol/clientCapabilities": {},
				"io.modelcontextprotocol/clientInfo": clientInfo,
			},
		});
		expect(discovered.result).toMatchObject({
			supportedVersions: [MODERN],
			resultType: "complete",
		});
		const initialized = await request(2, "initialize", {
			protocolVersion: LEGACY,
			capabilities: {},
			clientInfo,
		});
		expect(initialized.result).toMatchObject({
			protocolVersion: LEGACY,
			serverInfo: { name: "demo", version: "0.1.0" },
		});
		child.stdin.write(
			`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
		);
		const listed = await request(3, "tools/list", {});
		expect(jsonObject(listed.result, "the tools/list result").tools).toHaveLength(3);
		// The fields 2026-07-28 requires stay off a 2025-11-25 session.
		expect(listed.result).not.toHaveProperty("resultType");
		child.stdin.end();
		expect(await once(child, "exit")).toEqual([0, null]);
	});

	it("exits cleanly when the client hangs up", async () => {
		// An empty `input` closes stdin immediately, as a hanging-up client would.
		// SIGKILL: a server still running at the deadline is not left to handle a signal.
		const child = spawnSync(compiled, ["mcp"], {
			input: "",
			encoding: "utf8",
			timeout: 5000,
			killSignal: "SIGKILL",
		});
		expect(child.status).toBe(0);
		expect(child.stdout).toBe("");
	});

	// POSIX-only: on Windows, `child.kill()` terminates the process instead of signalling it.
	it.skipIf(process.platform === "win32")(
		"stops serving on the first SIGTERM while the client keeps stdin open",
		async () => {
			const child = spawn(compiled, ["mcp"], {
				stdio: ["pipe", "pipe", "inherit"],
				timeout: 3000,
				killSignal: "SIGKILL",
			});
			const exited = once(child, "exit");
			const replies = createInterface({ input: child.stdout });
			child.stdin.write(
				`${JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: {
						protocolVersion: LEGACY,
						capabilities: {},
						clientInfo: { name: "test", version: "0.0.0" },
					},
				})}\n`,
			);
			// A reply proves the server is serving before the signal arrives.
			await once(replies, "line");
			child.kill("SIGTERM");
			// The spawn timeout's SIGKILL would end a server that ignored the SIGTERM.
			expect(await exited).toEqual([null, "SIGTERM"]);
			child.stdin.end();
		},
	);
});
