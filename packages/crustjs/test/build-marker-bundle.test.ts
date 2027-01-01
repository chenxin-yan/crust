import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/test/support/perf-budget.ts";

// Only source entries should respond to the snapshot protocol.

const corePkg = resolve(import.meta.dirname, "..");

const ENTRY_SOURCE = `import { defineCommand, execute } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await execute(defineCommand("marker-cli").action(({ stdout }) => stdout("action ran")));
`;

// A program that defines a Context, and so needs the resolver the first entry is bundled without.
const CONTEXT_ENTRY_SOURCE = `import { defineCommand, execute, defineContext } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const greeting = defineContext("greeting").setup(() => "from a Context");
await execute(defineCommand("context-cli")
	.provide(greeting())
	.add(
		defineCommand("greet").use(greeting).action(async ({ ctx, stdout }) => stdout(await ctx.greeting)),
	));
`;

// A program that defines an Extension, whose builder has definition checks of its own.
const EXTENSION_ENTRY_SOURCE = `import { defineCommand, execute, defineExtension } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await execute(defineCommand("extension-cli")
	.extend(defineExtension("tagger").owns("tag")
		.flags({ tag: { type: "string", required: true } })
		.preRun(({ flags, stdout }) => stdout(flags.tag)))
	.action(({ stdout }) => stdout("action ran")));
`;

// A program that reads only the error class: nothing a command needs may come with it.
const ERROR_ENTRY_SOURCE = `import { CrustError } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
console.log(new CrustError("PARSE", "x").code);
`;

// Identify the Context resolver and availability check by their diagnostics.
const CONTEXT_TEXTS = [
	"cannot be constructed during invocation cleanup",
	"No provider for Context",
];

// Identify Extension cleanup, command parsing and section resolution by their diagnostics.
const EXTENSION_TEXTS = [
	"Extension cleanup can only be registered",
	"A command path starts with the root command",
	"Unknown section target",
];

function runWithSnapshotEnv(bundlePath: string, snapshotPath: string) {
	const result = spawnSync("bun", [bundlePath], {
		env: { ...process.env, CRUST_INTERNAL_SNAPSHOT_PATH: snapshotPath },
		encoding: "utf8",
		timeout: 30_000,
	});
	return { stdout: result.stdout, stderr: result.stderr, exitCode: result.status };
}

describe("a bundle that imports only CrustError", () => {
	it("drops the values other modules create as they load", () => {
		bundleBudget({
			name: "CrustError only",
			source: ERROR_ENTRY_SOURCE,
			target: "node",
			define: { __CRUST_BUILT__: "true" },
			// The Context symbols, the output stream prototype, and the keys a snapshot reads.
			absent: ["crust.defining", "crust.contextRuntime", "setPrototypeOf", "variadic"],
		});
	});
});

describe("programmatic consumers without a terminal entry", () => {
	it.each(["run(app, [])", "snapshot(app)"])("drops terminal execution for %s", (call) => {
		bundleBudget({
			name: call,
			source: `import { defineCommand, run, snapshot } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const app = defineCommand("tool").action(() => 42);
console.log(await ${call});`,
			target: "node",
			absent: ["Interrupted by SIGINT.", "build-report.json"],
		});
	});
});

describe("finished Bun/Node bundle with the build marker", () => {
	it("compiles out the snapshot protocol and dispatches the action", () => {
		const { path } = bundleBudget({
			name: "marked",
			source: ENTRY_SOURCE,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
			// Build-time definition checks compiled out when `__CRUST_BUILT__` is defined.
			absent: [
				"CRUST_INTERNAL_SNAPSHOT_PATH",
				"build-report.json",
				"omit the key instead",
				"must return the group builder it received",
				// Defining an application error is opt-in.
				"expected an error exitCode",
				// Without Extensions there is no custom diagnostic renderer to invoke.
				".diagnostic(",
				"Invalid diagnostic code",
				"Not a dense plain array",
				...EXTENSION_TEXTS,
			],
		});

		const snapshotPath = join(dirname(path), "marked-snapshot.json");
		const { stdout, stderr, exitCode } = runWithSnapshotEnv(path, snapshotPath);
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
		expect(stdout).toContain("action ran");
		expect(existsSync(snapshotPath)).toBe(false);
	});

	it("rejects a command whose required Extension was not installed at runtime", () => {
		const { path } = bundleBudget({
			name: "marked-missing-extension",
			source: `import { defineCommand, execute, defineExtension } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const guard = defineExtension("guard").preRun(() => { throw new Error("denied"); });
await execute(defineCommand("cli")
	.add(defineCommand("child").use(guard).action(({ stdout }) => stdout("unexpected"))), { argv: ["child"] });`,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
		});
		const result = spawnSync("bun", [path], { encoding: "utf8", timeout: 30_000 });
		expect(result.status).toBe(1);
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain(
			'uses Extension "guard", which the application does not extend',
		);
	});

	it("skips undefined flags and keeps argument and flag choices private after registration", () => {
		const { path } = bundleBudget({
			name: "marked-choices",
			source: `import { defineCommand, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const choices = ["safe"];
const app = defineCommand("cli")
	.args({ name: "mode", type: "string", choices })
	.flags({
		get format() {
			console.log("format");
			return { type: "string", choices, get description() { console.log("definition"); return "Format"; } };
		},
		get omitted() { console.log("omitted"); return undefined; },
	})
	.action(({ flags }) => console.log(Object.keys(flags).join(",")));
choices.push("late");
for (const input of [{ args: { mode: "safe" }, flags: { format: "safe" } }, { args: { mode: "late" } }, { flags: { format: "late" } }]) {
	console.log((await run(app, [], input)).status);
}`,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
		});
		const result = spawnSync("bun", [path], { encoding: "utf8", timeout: 30_000 });
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("format\nomitted\ndefinition\nformat\ncompleted\nfailed\nfailed\n");
	});

	it("keeps the snapshot protocol when bundled without the marker", () => {
		const { path } = bundleBudget({
			name: "unmarked",
			source: ENTRY_SOURCE,
			target: "bun",
			absent: CONTEXT_TEXTS,
		});
		const snapshotPath = join(dirname(path), "unmarked-snapshot.json");
		const { stdout, stderr, exitCode } = runWithSnapshotEnv(path, snapshotPath);
		expect(stderr).toBe("");
		expect(exitCode).toBe(0);
		expect(stdout).not.toContain("action ran");
		expect(JSON.parse(readFileSync(snapshotPath, "utf8"))).toMatchObject({
			meta: { name: "marker-cli" },
			hasAction: true,
		});
	});
});

describe("bundle of a program and what Core does with Contexts", () => {
	it("keeps it, and it resolves, when the program defines a Context", () => {
		const { path } = bundleBudget({
			name: "context",
			source: CONTEXT_ENTRY_SOURCE,
			target: "bun",
			present: CONTEXT_TEXTS,
		});
		const result = spawnSync("bun", [path, "greet"], { encoding: "utf8", timeout: 30_000 });
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("from a Context\n");
	});
});

describe("bundle of a program and what Core does with Extensions", () => {
	it("keeps observing hooks without the structured parser or definition checks", () => {
		const { path } = bundleBudget({
			name: "marked-extension",
			present: EXTENSION_TEXTS,
			source: EXTENSION_ENTRY_SOURCE,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
			absent: [
				// Built Extensions neither copy ownership lists nor validate definition keys.
				".owns.",
				'"inherited","toJSON"',
				"no installed Extension owns",
				// A hook without binding does not need the structured-input parser.
				"Expected an occurrence array",
				"after omitted argument",
			],
		});
		const result = spawnSync("bun", [path, "--tag", "observed"], {
			encoding: "utf8",
			timeout: 30_000,
		});
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("observed\naction ran\n");
	});
});
