import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineCommand, run } from "crustjs";
import { help } from "crustjs/extensions";
import { captureExecute } from "crustjs/testing";
import { describe, expect, it } from "vite-plus/test";

import { startupBudget } from "../../../packages/crust/test/support/perf-budget";
import { app as agents } from "../examples/guide/agents";
import { database } from "../examples/guide/contexts-setup";
import { limits } from "../examples/guide/diagnostics";
import { debug } from "../examples/guide/error-handling";
import { audited, list } from "../examples/guide/extensions-provider-flags";
import {
	lines as linesExample,
	list as listExample,
	log as logExample,
	status as statusExample,
	upper as upperExample,
} from "../examples/guide/terminal-io";
import { app as completeExample } from "../examples/modules/completion-complete";
import { app as extensionsExample } from "../examples/modules/extensions/index";
import { users } from "../examples/modules/format";
import { app as quickStart } from "../examples/quick-start/subcommand";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const runGuideExample = (file: string, args: Array<string>, cwd?: string) =>
	spawnSync(
		"bun",
		[fileURLToPath(new URL(`../examples/guide/${file}`, import.meta.url)), ...args],
		{
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
			timeout: 10_000,
		},
	);

it("the landing command greets by name and exposes its inputs through help and schema", () => {
	const cli = fileURLToPath(new URL("../examples/landing/greet.ts", import.meta.url));
	const greet = (...args: Array<string>) => {
		const result = spawnSync("bun", [cli, ...args], { encoding: "utf8", timeout: 5000 });
		expect(result.status, result.stderr).toBe(0);
		expect(result.stderr).toBe("");
		return result.stdout;
	};

	expect(greet()).toBe("Hello, world!\n");
	expect(greet("Ada", "-s")).toBe("HELLO, ADA!\n");
	expect(greet("Ada", "--shout")).toBe("HELLO, ADA!\n");
	const usage = greet("--help");
	expect(usage).toContain("greet [name]");
	expect(usage).toContain("-s, --shout");
	expect(JSON.parse(greet("schema"))).toMatchObject({
		input: {
			properties: {
				name: { type: "string", default: "world" },
				shout: { type: "boolean" },
			},
		},
	});
});

it("the docs overview command prints the file size as text or JSON without extra output", async () => {
	const cli = fileURLToPath(new URL("../examples/landing/size.ts", import.meta.url));
	const file = import.meta.filename;
	const bytes = (await readFile(file)).length;
	for (const args of [[], ["--json"]]) {
		const result = spawnSync("bun", [cli, file, ...args], { encoding: "utf8", timeout: 5000 });
		expect(result.status, result.stderr).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe(args.length ? JSON.stringify({ bytes }) + "\n" : `${bytes} bytes\n`);
	}
});

it("both Quick start actions return data when the root selects JSON", async () => {
	for (const [argv, data] of [
		[["Ada"], { name: "Ada", greeting: "Hello" }],
		[["build", "--minify"], { minify: true }],
	] as const) {
		expect(await captureExecute(quickStart, [...argv, "--json"])).toEqual({
			stdout: JSON.stringify(data) + "\n",
			stderr: "",
			exitCode: 0,
		});
	}
});

it("the output guide keeps progress separate from answers and events", () => {
	for (const file of ["results-and-output.ts", "results-and-output-stream.ts"]) {
		const text = runGuideExample(file, ["api"]);
		expect(text).toMatchObject({ status: 0, stdout: "api: ok\n", stderr: "Checking api...\n" });
		const json = runGuideExample(file, ["api", "--json"]);
		expect(json).toMatchObject({ status: 0, stderr: text.stderr });
		const result = { target: "api", ok: true };
		const records =
			file === "results-and-output.ts"
				? [result]
				: [
						{ type: "event", data: { step: "connect" } },
						{ type: "result", data: result },
					];
		expect(json.stdout).toBe(records.map((record) => JSON.stringify(record) + "\n").join(""));
	}
});

it("the disposable Context example cleans up after success and failure", async () => {
	for (const fail of [false, true]) {
		const app = defineCommand("work")
			.provide(database())
			.use(database)
			.action(async ({ ctx, stdout }) => {
				const db = await ctx.database;
				if (fail) {
					throw new Error("query failed");
				}
				stdout(db.query("select 1"));
			});
		const outcome = await run(app, []);
		expect(outcome.status).toBe(fail ? "failed" : "completed");
		expect(outcome.stdout).toBe(
			fail
				? "database opened\ndatabase closed\n"
				: "database opened\nselect 1: ok\ndatabase closed\n",
		);
	}
});

it("the audited confirmation example reads its Context only after a completed run", async () => {
	const app = defineCommand("my-cli").extend(audited, help()).add(list);
	expect(await run(app, ["list"], { flags: { help: true } })).toMatchObject({
		status: "handled",
		by: "crust:help",
	});
	const outcome = await run(app, ["list"], { flags: { yes: true } });
	expect(outcome.status).toBe("completed");
	expect(outcome.stdout).toBe("a b\n");
	expect(outcome.stderr).toContain("confirmation skipped with --yes");
});

it("the diagnostics example reads typed advice separately from the items", () => {
	expect(limits).toEqual([2]);
});

it("the terminal I/O examples write bytes, answer for the terminal, and read stdin", async () => {
	expect((await captureExecute(listExample, ["-0"], { raw: true })).stdout).toBe("a.txt\0b.txt\0");
	expect((await captureExecute(statusExample, [])).stdout).toBe("api\trunning\nworker\tstopped\n");
	expect((await captureExecute(statusExample, [], { isTTY: true })).stdout).toBe(
		"name    state\napi     running\nworker  stopped\n",
	);
	expect(await captureExecute(linesExample, [], { stdin: "a\nb\n" })).toMatchObject({
		stdout: "2\n",
		exitCode: 0,
	});
	expect(await captureExecute(linesExample, ["-"], { isTTY: true })).toMatchObject({
		stderr: "Error: Pass a file, or pipe text to stdin.\n",
		exitCode: 2,
	});
	expect((await captureExecute(upperExample, [], { stdin: "shout" })).stdout).toBe("SHOUT");
	const truncated = Uint8Array.of(0x63, 0x61, 0x66, 0xc3);
	expect((await captureExecute(upperExample, [], { stdin: truncated })).stdout).toBe("CAF\uFFFD");
	expect((await captureExecute(logExample, [])).stdout).toMatch(/^line 1\n[^]*line 500\n$/);
});

it("the table example leaves JSON to the renderer", async () => {
	expect((await captureExecute(users, [])).stdout).toBe("id  name\n1   Ada\n2   Linus\n");
	expect(await captureExecute(users, ["--json"])).toMatchObject({
		exitCode: 0,
		stdout: '[{"id":1,"name":"Ada"},{"id":2,"name":"Linus"}]\n',
		stderr: "",
	});
});

it("completion example prints the branches that start with the typed word", async () => {
	expect(
		await captureExecute(completeExample, ["__complete", "--", "my-cli checkout branch", "re"]),
	).toEqual({ stdout: "release\n", stderr: "", exitCode: 0 });
});

it("extensions example prints the version for `--version` on the actionless root", async () => {
	const outcome = await run(extensionsExample, [], { flags: { version: true } });
	expect(outcome).toMatchObject({ status: "handled", by: "crust:version" });
	expect(outcome.stdout).toBe("my-cli v0.2.0\n");
});

it.each([
	["validate", 2, "", 'Error: Missing required flag "--name"\n'],
	[
		"cleanup",
		1,
		"",
		"Error: Deployment service is unavailable. Try again later.\nClosed database\n",
	],
	["config", 1, "", "Error: No app.config.json found. Run `app init` to create one.\n"],
	["search", 2, "", 'Error: Missing required argument "<pattern>"\n'],
	["cancel", 130, "", ""],
	["inspect", 0, "app.config.json\n", ""],
])(
	"error-handling example %s prints only its own diagnostics",
	(scenario, exitCode, stdout, stderr) => {
		const result = runGuideExample("error-handling.ts", [scenario]);
		expect(result.error).toBeUndefined();
		expect(result.status).toBe(exitCode);
		expect(result.stdout).toBe(stdout);
		expect(result.stderr).toBe(stderr);
	},
);

it.each([
	[
		["deploy", "--input", '{"target":"staging","release":"v2"}'],
		0,
		"",
		"Deploying v2 to staging\nNext steps:\n  Watch the rollout:\n    my-cli status staging\n",
	],
	[
		["deploy", "staging", "--json"],
		0,
		'{"target":"staging","release":"latest","dryRun":false}\n',
		"Deploying latest to staging\n" +
			JSON.stringify({
				type: "diagnostic",
				code: "NEXT_STEPS",
				level: "notice",
				message: "Next steps:\n  Watch the rollout:\n    my-cli status staging",
				details: {
					steps: [{ command: "my-cli status staging", description: "Watch the rollout" }],
				},
			}) +
			"\n",
	],
	[["status", "prod"], 0, "prod: healthy\n", "build: done\nship: done\n"],
	[
		["status", "prod", "--json"],
		0,
		'{"type":"event","data":{"step":"build"}}\n{"type":"event","data":{"step":"ship"}}\n{"type":"result","data":{"target":"prod","healthy":true}}\n',
		"build: done\nship: done\n",
	],
	[["releases", "--json"], 0, '[{"id":"r2","target":"prod"},{"id":"r1","target":"staging"}]\n', ""],
	[
		["releases", "--fields", "target,revision", "--json"],
		0,
		'[{"target":"prod","revision":"v2"},{"target":"staging","revision":"v1"}]\n',
		"",
	],
	[
		["releases", "--fields", "revision", "--fields", "id"],
		0,
		"id=r2 revision=v2\nid=r1 revision=v1\n",
		"",
	],
	[["deploy", "prod", "--dry-run"], 0, "Would deploy latest to prod\n", ""],
	[
		["deploy", "prod"],
		1,
		"",
		"Error: Confirmation required: Deploy latest to prod? Pass --yes to confirm.\n",
	],
	[
		["deploy", "prod", "--yes"],
		0,
		"",
		"Deploying latest to prod\nNext steps:\n  Watch the rollout:\n    my-cli status prod\n",
	],
	[["init"], 1, "", "Error: Prompts require an interactive terminal (TTY).\n"],
	[["init", "--name", "demo"], 0, "Created demo in us-east-1\n", ""],
])("agents guide example %j prints what the guide shows", (argv, exitCode, stdout, stderr) => {
	const result = runGuideExample("agents.ts", argv);
	expect(result.error).toBeUndefined();
	expect(result.status).toBe(exitCode);
	expect(result.stdout).toBe(stdout);
	expect(result.stderr).toBe(stderr);
});

it("returns only the requested release fields to programmatic callers", async () => {
	const outcome = await run(agents, ["releases"], { flags: { fields: ["revision"] } });
	if (outcome.status !== "completed") {
		throw new Error("Expected releases to complete");
	}
	expect(outcome.result).toEqual([{ revision: "v2" }, { revision: "v1" }]);
});

it.each(["id,unknown", "__proto__", ","])(
	"rejects --fields %s without printing release data",
	(fields) => {
		const result = runGuideExample("agents.ts", ["releases", "--fields", fields, "--json"]);
		expect(result.status).toBe(2);
		expect(result.stdout).toBe("");
		expect(JSON.parse(result.stderr)).toMatchObject({ code: "VALIDATION" });
	},
);

describe("commands guide plugin fallback", () => {
	const entry = join(import.meta.dirname, "../examples/guide/commands-plugins.ts");
	const tool = startupBudget({ name: "plugin example", entry });

	it("runs a built-in command without loading the plugin launcher", () => {
		expect(tool.expectRun(["build"], { doesNotLoad: ["node:child_process"] }).stdout).toBe(
			"building\n",
		);
	});

	it("handles a missing plugin in Node ESM source, before bundling", () => {
		const result = spawnSync(process.execPath, [entry, "lint"], {
			env: { PATH: join(import.meta.dirname, "../examples/guide"), NO_COLOR: "1" },
			encoding: "utf8",
			timeout: 10_000,
		});
		expect(result.status, result.stderr).toBe(2);
		expect(result.stderr).toContain('Error: Unknown command "lint".');
	});
});

it("commands guide sections example prints what the guide shows", async () => {
	const result = runGuideExample("commands-sections.ts", ["deploy", "--help"]);
	const guide = await read("../content/docs/guide/commands.mdx");
	expect(result.status).toBe(0);
	expect(guide).toContain(`$ my-cli deploy --help\n${result.stdout}\`\`\``);
});

it("commands guide alias example expands only a first word that is an alias", () => {
	expect(runGuideExample("commands-aliases.ts", ["co", "12"])).toMatchObject({
		status: 0,
		stdout: "checking out #12\n",
	});
	expect(runGuideExample("commands-aliases.ts", ["pr", "co", "12"])).toMatchObject({
		status: 2,
		stderr: 'Error: Unknown command "co".\n',
	});
});

it.each([
	[["b", "a", "b"], 0, "b\n"],
	[["z", "a"], 1, ""],
])("error-handling exit-code example searching %j exits %i", (argv, exitCode, stdout) => {
	const result = runGuideExample("error-handling.ts", ["search", ...argv]);
	expect(result).toMatchObject({ status: exitCode, stdout, stderr: "" });
});

it("error-handling example reports an unreadable config as is, not as missing", async () => {
	const cwd = await mkdtemp(join(tmpdir(), "crust-docs-"));
	try {
		await mkdir(join(cwd, "app.config.json"));
		const result = runGuideExample("error-handling.ts", ["config"], cwd);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/^Error: EISDIR/);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

it("error-handling debug example prints the stack and the cause chain under --debug", () => {
	const result = runGuideExample("error-handling.ts", ["debug", "--debug"]);
	expect(result.status).toBe(1);
	expect(result.stdout).toBe("");
	expect(result.stderr).toMatch(/^Error: No app\.config\.json found\./);
	expect(result.stderr).toMatch(/\n {4}at /);
	expect(result.stderr).toMatch(/\nCaused by: Error: ENOENT/);
	expect(runGuideExample("error-handling.ts", ["debug"]).stderr).toBe(
		"Error: No app.config.json found. Run `app init` to create one.\n",
	);
});

it("error-handling debug example prints a deep cause chain to its root", async () => {
	let error = new Error("ROOT_CAUSE");
	for (let depth = 1; depth <= 6; depth++) {
		error = new Error(`WRAPPER_${depth}`, { cause: error });
	}
	const app = defineCommand("app")
		.extend(debug)
		.action(() => {
			throw error;
		});
	const { stderr } = await captureExecute(app, ["--debug"]);
	expect(stderr.match(/^(?:Caused by: )?Error: \w+$/gm)).toEqual([
		"Error: WRAPPER_6",
		...[5, 4, 3, 2, 1].map((depth) => `Caused by: Error: WRAPPER_${depth}`),
		"Caused by: Error: ROOT_CAUSE",
	]);
});

it("error-handling debug example prints each error of a cause cycle once", async () => {
	const first = new Error("CYCLE_A");
	first.cause = new Error("CYCLE_B", { cause: first });
	const app = defineCommand("app")
		.extend(debug)
		.action(() => {
			throw first;
		});
	const { stderr } = await captureExecute(app, ["--debug"]);
	expect(stderr.match(/^(?:Caused by: )?Error: \w+$/gm)).toEqual([
		"Error: CYCLE_A",
		"Caused by: Error: CYCLE_B",
	]);
});

it("error-handling debug example prints no error fields besides stacks", async () => {
	const app = defineCommand("app")
		.extend(debug)
		.flags({ token: { type: "string" } })
		.action(({ flags }) => {
			const request = { headers: { authorization: flags.token } };
			throw Object.assign(
				new Error("request failed", { cause: Object.assign(new Error("401"), { request }) }),
				{
					request,
				},
			);
		});
	const { stderr } = await captureExecute(app, ["--debug", "--token", "SECRET_SENTINEL"]);
	expect(stderr).not.toContain("SECRET_SENTINEL");
	expect(stderr).toMatch(/^Error: request failed\n/);
	expect(stderr).toContain("Caused by: Error: 401");
});

it.each([
	[[], {}, "Uploading 3 files...\nPublished v1.2.0\n"],
	[["-q"], {}, "Published v1.2.0\n"],
	[["--quiet"], {}, "Published v1.2.0\n"],
	[[], { APP_QUIET: "1" }, "Published v1.2.0\n"],
	[["--no-quiet"], { APP_QUIET: "1" }, "Uploading 3 files...\nPublished v1.2.0\n"],
])("error-handling quiet example publishes with %j and %j", (argv, env, stdout) => {
	const result = spawnSync(
		"bun",
		[
			fileURLToPath(new URL("../examples/guide/error-handling.ts", import.meta.url)),
			"quiet",
			"publish",
			...argv,
		],
		{ encoding: "utf8", env: { ...process.env, ...env }, timeout: 10_000 },
	);
	expect(result.status).toBe(0);
	expect(result.stdout).toBe(stdout);
	expect(result.stderr).toBe("");
});

it("error-handling debug example leaves cancellation silent under --debug", async () => {
	const app = defineCommand("app")
		.extend(debug)
		.action(() => {
			throw new DOMException("Cancelled", "AbortError");
		});
	expect(await captureExecute(app, ["--debug"])).toEqual({ stdout: "", stderr: "", exitCode: 130 });
});

it("build guide example names its root after the guide's `bin` launcher", async () => {
	const example = await read("../examples/guide/build.ts");
	const guide = await read("../content/docs/guide/build-and-distribution.mdx");
	const rootName = /const cli = defineCommand\("([^"]+)"\)/.exec(example)?.[1];
	const launcher = /node \.crust\/root\/bin\/([^.\s]+)\.js origin/.exec(guide)?.[1];
	expect(launcher).toBeDefined();
	expect(rootName).toBe(launcher);
});
