import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { help } from "../../src/extensions/help.ts";
import { jsonInput } from "../../src/extensions/json-input.ts";
import { json } from "../../src/extensions/json.ts";
import { run as runApp, defineCommand, CrustError, defineExtension } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

function deployApp() {
	return defineCommand("app")
		.extend(jsonInput())
		.args({ name: "target", type: "string", required: true })
		.flags({
			region: { type: "string", default: "us" },
			force: { type: "boolean", default: false },
			tags: { type: "string", multiple: true },
			origin: { type: "url" },
		})
		.action(({ args, flags, stdout }) => {
			const { target } = args;
			const { region, force, tags, origin } = flags;
			const result = { target, region, force, tags, origin: origin?.href };
			stdout(JSON.stringify(result));
			return result;
		});
}

const srcDir = join(import.meta.dirname, "../../src");

/** Runs `script` as a module on `command` with `stdin` piped in. */
function runScript(command: string, options: ReadonlyArray<string>, script: string, stdin: string) {
	return spawnSync(command, [...options, "-e", script], {
		cwd: srcDir,
		input: stdin,
		encoding: "utf8",
		timeout: 10_000,
	});
}

async function failure(payload: string) {
	const outcome = await runApp(deployApp(), [], {
		args: { target: "typed" },
		flags: { input: payload },
	});
	if (outcome.status !== "failed") {
		throw new Error(`expected a failure, got ${outcome.status}`);
	}
	if (!(outcome.error instanceof CrustError)) {
		throw new Error("expected a CrustError", { cause: outcome.error });
	}
	return outcome.error;
}

describe("jsonInput", () => {
	const tempDirs: Array<string> = [];

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("binds args and flags from inline JSON", async () => {
		const payload = JSON.stringify({
			target: "prod",
			region: "eu",
			force: true,
			tags: ["a", "b"],
			origin: "https://example.com/",
		});

		const { stdout, exitCode } = await captureExecute(deployApp(), ["--input", payload]);

		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout)).toEqual({
			target: "prod",
			region: "eu",
			force: true,
			tags: ["a", "b"],
			origin: "https://example.com/",
		});
	});

	it("documents --input in a root help section that subcommands do not repeat", async () => {
		const app = defineCommand("app")
			.extend(jsonInput(), help())
			.add(defineCommand("deploy").action(() => {}));

		expect((await captureExecute(app, ["--help"])).stdout).toContain("JSON input:");
		expect((await captureExecute(app, ["deploy", "--help"])).stdout).not.toContain("JSON input:");
	});

	it("lets arguments and flags given on argv win over the same JSON keys", async () => {
		const { stdout } = await captureExecute(deployApp(), [
			"staging",
			"--region",
			"us",
			"--input",
			'{"target":"prod","region":"eu","force":true}',
		]);

		expect(JSON.parse(stdout)).toMatchObject({ target: "staging", region: "us", force: true });
	});

	it("never converts JSON values that argv overrides", async () => {
		const origin = await captureExecute(deployApp(), [
			"prod",
			"--origin",
			"https://example.com/",
			"--input",
			'{"origin":"not a url"}',
		]);
		const target = await captureExecute(deployApp(), ["--input", '{"target":1}', "--", "prod"]);

		expect(origin.exitCode).toBe(0);
		expect(JSON.parse(origin.stdout)).toMatchObject({ origin: "https://example.com/" });
		expect(target.exitCode).toBe(0);
		expect(JSON.parse(target.stdout)).toMatchObject({ target: "prod" });
	});

	it("passes an object to a json flag's schema, which validates it", async () => {
		const named = {
			"~standard": {
				version: 1 as const,
				vendor: "test",
				validate: (value: unknown) =>
					typeof value === "object" && value !== null && "name" in value
						? { value }
						: { issues: [{ message: "name is required" }] },
			},
		};
		const app = defineCommand("app")
			.extend(jsonInput())
			.flags({ body: { type: "json", schema: named } })
			.action(({ flags, stdout }) => stdout(JSON.stringify(flags.body)));

		const valid = await captureExecute(app, ["--input", '{"body":{"name":"a"}}']);
		expect(valid.exitCode, valid.stderr).toBe(0);
		expect(JSON.parse(valid.stdout)).toEqual({ name: "a" });
		const invalid = await captureExecute(app, ["--input", '{"body":{}}']);
		expect(invalid.exitCode).toBe(2);
		expect(invalid.stderr).toContain("flags.body: name is required");
	});

	it("reads JSON from a file named with @", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-input-"));
		tempDirs.push(dir);
		const file = join(dir, "input.json");
		writeFileSync(file, '{"target":"prod","region":"eu"}');

		const { stdout, exitCode } = await captureExecute(deployApp(), ["--input", `@${file}`]);

		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout)).toMatchObject({ target: "prod", region: "eu" });

		// `~` is the home directory. POSIX walks `..` through the symlink; Windows collapses it first.
		const posix = process.platform !== "win32";
		mkdirSync(join(dir, "releases", "current"), { recursive: true });
		if (posix) {
			symlinkSync(join(dir, "releases", "current"), join(dir, "active"));
		}
		writeFileSync(join(dir, "releases", "input.json"), '{"target":"staging"}');
		vi.stubEnv("HOME", dir);
		vi.stubEnv("USERPROFILE", dir);
		try {
			const home = await captureExecute(deployApp(), ["--input", "@~/active/../input.json"]);
			expect(JSON.parse(home.stdout)).toMatchObject({ target: posix ? "staging" : "prod" });
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("replaces typed run() input with JSON passed as the input flag", async () => {
		const outcome = await runApp(deployApp(), [], {
			args: { target: "typed" },
			flags: { input: '{"target":"prod"}' },
		});

		expect(outcome).toMatchObject({
			status: "completed",
			result: { target: "prod", region: "us" },
		});
	});

	it.each([
		["unparseable JSON", '{"token":"s3cr3t', /^--input: invalid inline JSON\.$/],
		[
			"a JSON array",
			'["prod"]',
			/^--input: expected a JSON object keyed by argument and flag names/,
		],
		["JSON null", "null", /^--input: expected a JSON object keyed by argument and flag names/],
		["an unreadable file", "@/nonexistent/crust-input.json", /^--input: cannot read/],
		[
			"an invalid URL",
			'{"target":"prod","origin":"not a url"}',
			/^Invalid URL for --origin \(missing protocol — e\.g\. https:\/\/example\.com\)\.$/,
		],
	])("fails with a PARSE error for %s", async (_label, payload, message) => {
		const error = await failure(payload);

		expect(error).toMatchObject({ code: "PARSE" });
		expect(error.message).toMatch(message);
	});

	it("names a malformed @file without quoting its JSON or attaching the parse error", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-input-"));
		tempDirs.push(dir);
		const file = join(dir, "input.json");
		writeFileSync(file, '{"token":"s3cr3t');

		const error = await failure(`@${file}`);

		expect(error).toMatchObject({ code: "PARSE", message: `--input: invalid JSON in "${file}".` });
		expect(error.cause).toBeUndefined();
	});

	it("reports unknown keys and mistyped values as the structured binder does", async () => {
		expect(await failure('{"target":"prod","nope":1}')).toMatchObject({
			code: "PARSE",
			message: 'Unknown flag "--nope"',
		});
		expect(await failure('{"target":"prod","force":"yes"}')).toMatchObject({
			code: "PARSE",
			message: "Expected a boolean for --force.",
		});
	});

	it("rejects commands whose input is not one flat object only when --input is given", async () => {
		const shared = defineCommand("app")
			.extend(jsonInput())
			.args({ name: "target", type: "string", default: "arg-default" })
			.flags({ target: { type: "string", default: "flag-default" } })
			.action(({ args, flags }) => `${args.target} ${flags.target}`);

		expect(await runApp(shared, [], { flags: { input: "{}" } })).toMatchObject({
			status: "failed",
			error: {
				code: "PARSE",
				message: expect.stringMatching(/^--input: Command "app" declares/),
			},
		});
		expect(await runApp(shared, [], {})).toMatchObject({
			status: "completed",
			result: "arg-default flag-default",
		});
	});

	it("reads --input before a flag handler such as --help takes over", async () => {
		const app = defineCommand("app")
			.extend(jsonInput(), help())
			.action(() => "ran");

		const valid = await captureExecute(app, ["--input", "{}", "--help"]);
		const unreadable = await captureExecute(app, [
			"--input",
			"@/nonexistent/crust-input.json",
			"--help",
		]);

		expect(valid.exitCode).toBe(0);
		expect(valid.stdout).toContain("--input");
		// --input fails first; help then wins over the failure, keeping its usage-error exit code.
		expect(unreadable).toMatchObject({ stderr: "", exitCode: 2 });
		expect(unreadable.stdout).toContain("Usage:");
	});

	it("binds before every preRun, including one registered before jsonInput()", async () => {
		const seen: Array<unknown> = [];
		const check = defineExtension("check").preRun(
			({ input }) => void seen.push(input.flags.region),
		);
		const app = defineCommand("app")
			.extend(check, jsonInput())
			.flags({ region: { type: "string", default: "us" } })
			.action(() => {});

		expect(await captureExecute(app, ["--input", '{"region":"eu"}'])).toMatchObject({
			exitCode: 0,
		});
		expect(seen).toEqual(["eu"]);
	});

	// Extension flags configure the invocation, so command input leaves them out.
	it.each(["json", "help"])("rejects the Extension flag %s as JSON input", async (flag) => {
		const app = defineCommand("app")
			.extend(jsonInput(), json(), help())
			.action(() => ({ ok: true }));

		expect(await captureExecute(app, ["--input", JSON.stringify({ [flag]: true })])).toEqual({
			stdout: "",
			stderr: `Error: Flag "--${flag}" is not command input: set it on the command line\n`,
			exitCode: 2,
		});
	});

	it("binds an argument that shares the --input flag's name", async () => {
		const app = defineCommand("app")
			.extend(jsonInput())
			.args({ name: "input", type: "string", required: true })
			.action(({ args, stdout }) => stdout(args.input));

		expect(await captureExecute(app, ["--input", '{"input":"a.txt"}'])).toMatchObject({
			stdout: "a.txt\n",
			exitCode: 0,
		});
	});

	// A setup failure comes after flags are bound, so json() still renders it.
	it.each([
		["input first", () => [jsonInput(), json()] as const],
		["json first", () => [json(), jsonInput()] as const],
	])("renders an --input error as one JSON line under --json (%s)", async (_order, extensions) => {
		const app = defineCommand("app")
			.extend(...extensions())
			.action(() => ({ ok: true }));

		const { stdout, stderr, exitCode } = await captureExecute(app, ["--json", "--input", "{bad"]);
		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 2 });
		expect(stderr).toMatch(/^[^\n]*\n$/);
		expect(JSON.parse(stderr)).toMatchObject({
			code: "PARSE",
			message: "--input: invalid inline JSON.",
		});
	});

	// Tests run on Node; spawn each runtime so stdin is a real pipe.
	it.each([
		["node", process.execPath, ["--input-type=module"], ""],
		["bun", "bun", [], ""],
		[
			"node after setEncoding",
			process.execPath,
			["--input-type=module"],
			'process.stdin.setEncoding("utf8");',
		],
		[
			"node after pause",
			process.execPath,
			["--input-type=module"],
			"process.stdin.on('data', () => {}).pause();",
		],
	])("reads JSON from stdin for - on %s", (_runtime, command, options, prelude) => {
		const script = `
			${prelude}
			import { defineCommand, execute } from "./index.ts";
			import { jsonInput } from "./extensions/json-input.ts";
			const app = defineCommand("app")
				.extend(jsonInput())
				.flags({ region: { type: "string", default: "us" } })
				.action(({ flags, stdout }) => stdout(flags.region));
			process.exitCode = await execute(app, { argv: ["--input", "-"] });
		`;
		const run = runScript(command, options, script, '{"region":"eu"}');

		expect(run.stderr).toBe("");
		expect(run.stdout.trim()).toBe("eu");
		expect(run.status).toBe(0);
	});

	it("refuses - while another reader consumes stdin", () => {
		const script = `
			import { defineCommand, execute } from "./index.ts";
			import { jsonInput } from "./extensions/json-input.ts";
			process.stdin.on("data", () => {});
			const app = defineCommand("app").extend(jsonInput()).action(() => {});
			process.exitCode = await execute(app, { argv: ["--input", "-"] });
			process.stdin.destroy();
		`;
		const run = runScript(process.execPath, ["--input-type=module"], script, "{}");

		expect(run.stderr).toBe(
			"Error: --input: cannot read stdin (stdin is in use by another reader)\n",
		);
		expect(run.status).toBe(2);
	});

	// An earlier consumer read stdin to EOF; its `end` event cannot fire again.
	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])("reads stdin that already ended as empty input on %s", (_runtime, command, options) => {
		const script = `
			import { defineCommand, execute } from "./index.ts";
			import { jsonInput } from "./extensions/json-input.ts";
			for await (const _ of process.stdin);
			const app = defineCommand("app").extend(jsonInput()).action(() => {});
			process.exitCode = await execute(app, { argv: ["--input", "-"] });
		`;
		const run = runScript(command, options, script, '{"region":"eu"}');

		expect(run.stderr).toContain("--input: invalid JSON from stdin.");
		expect(run.status).toBe(2);
	});

	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])(
		"cancels a pending stdin read on SIGINT on %s",
		async (_runtime, command, options) => {
			const script = `
			import { defineCommand, execute, defineExtension } from "./index.ts";
			import { jsonInput } from "./extensions/json-input.ts";
			const ready = defineExtension("ready").setup(({ stderr }) => stderr("ready"));
			const app = defineCommand("app").extend(ready, jsonInput()).action(() => {});
			process.exitCode = await execute(app, { argv: ["--input", "-"] });
		`;
			// stdin stays open, so only cancellation can end the read.
			const child = spawn(command, [...options, "-e", script], { cwd: srcDir });
			const watchdog = setTimeout(() => child.kill("SIGKILL"), 3000);
			child.stderr.once("data", () => child.kill("SIGINT"));
			const [code, signal] = await once(child, "exit");
			clearTimeout(watchdog);
			child.stdin.end();

			// Core ends a signal-cancelled run by re-raising the signal.
			expect({ code, signal }).toEqual({ code: null, signal: "SIGINT" });
		},
		10_000,
	);
});
