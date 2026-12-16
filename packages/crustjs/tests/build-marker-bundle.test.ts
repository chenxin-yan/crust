import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { beforeAll, describe, expect, it } from "vite-plus/test";

import { bundleBudget } from "../../crust/tests/perf-budget.ts";
import { ensureDist } from "./helpers.ts";

// Only source entries should respond to the snapshot protocol.

const corePkg = resolve(import.meta.dirname, "..");

const ENTRY_SOURCE = `import { Crust, execute } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await execute(new Crust("marker-cli").action(({ stdout }) => stdout("action ran")));
`;

// A program that defines a Context, and so needs the resolver the first entry is bundled without.
const CONTEXT_ENTRY_SOURCE = `import { Crust, execute, defineContext } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const greeting = defineContext("greeting").setup(() => "from a Context");
await execute(new Crust("context-cli")
	.provide(greeting())
	.command("greet", (greet) =>
		greet.use(greeting).action(async ({ ctx, stdout }) => stdout(await ctx.greeting)),
	));
`;

// A program that defines an Extension, whose builder has definition checks of its own.
const EXTENSION_ENTRY_SOURCE = `import { Crust, execute, defineExtension } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
await execute(new Crust("extension-cli")
	.extend(defineExtension("tagger").owns("tag")
		.flags({ tag: { type: "string", required: true } })
		.preRun(({ flags, stdout }) => stdout(flags.tag)))
	.action(({ stdout }) => stdout("action ran")));
`;

// A program that reads only the error class: nothing a command needs may come with it.
const ERROR_ENTRY_SOURCE = `import { CrustError } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
console.log(new CrustError("PARSE", "x").code);
`;

beforeAll(ensureDist);

function runWithSnapshotEnv(bundlePath: string, snapshotPath: string) {
	const result = spawnSync("bun", [bundlePath], {
		env: { ...process.env, CRUST_INTERNAL_SNAPSHOT_PATH: snapshotPath },
		encoding: "utf8",
		timeout: 30_000,
	});
	return { stdout: result.stdout, stderr: result.stderr, exitCode: result.status };
}

describe("a bundle that imports only CrustError", () => {
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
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
	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it.each(["run(app, [])", "snapshot(app)"])("drops terminal execution for %s", (call) => {
		bundleBudget({
			name: call,
			source: `import { Crust, run, snapshot } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const app = new Crust("tool").action(() => 42);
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
			source: `import { Crust, execute, defineExtension } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const guard = defineExtension("guard").preRun(() => { throw new Error("denied"); });
await execute(new Crust("cli")
	.command("child", (cmd) => cmd.use(guard).action(({ stdout }) => stdout("unexpected"))), { argv: ["child"] });`,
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

	it("keeps argument and flag choices private after registration", () => {
		const { path } = bundleBudget({
			name: "marked-choices",
			source: `import { Crust, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
const choices = ["safe"];
const app = new Crust("cli")
	.args({ name: "mode", type: "string", choices })
	.flags({ format: { type: "string", choices } })
	.action(() => {});
choices.push("late");
for (const input of [{ args: { mode: "safe" }, flags: { format: "safe" } }, { args: { mode: "late" } }, { flags: { format: "late" } }]) {
	console.log((await run(app, [], input)).status);
}`,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
		});
		const result = spawnSync("bun", [path], { encoding: "utf8", timeout: 30_000 });
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("completed\nfailed\nfailed\n");
	});

	it("keeps the snapshot protocol when bundled without the marker", () => {
		const { path } = bundleBudget({ name: "unmarked", source: ENTRY_SOURCE, target: "bun" });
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
	// Text only that code has: the resolver's error for a Context first read during cleanup, and
	// the availability check's for a Context nothing provides.
	const CONTEXT_TEXTS = [
		"cannot be constructed during invocation cleanup",
		"No provider for Context",
	];

	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("leaves it out when the program defines no Context", () => {
		bundleBudget({
			name: "no-context",
			source: ENTRY_SOURCE,
			target: "bun",
			absent: CONTEXT_TEXTS,
		});
	});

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
	// Text only that code has: `defer` in an `onError` hook, `parseCommandArgv` on an Extension
	// context, and a built CLI's stop for an Extension section that names no command.
	const EXTENSION_TEXTS = [
		"Extension cleanup can only be registered",
		"A command path starts with the root command",
		"Unknown section target",
	];

	// oxlint-disable-next-line vitest/expect-expect -- `bundleBudget` asserts.
	it("leaves it out when the program extends nothing", () => {
		bundleBudget({
			name: "no-extension",
			source: ENTRY_SOURCE,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
			absent: EXTENSION_TEXTS,
		});
	});

	it("keeps observing hooks without the structured parser or definition checks", () => {
		const { path } = bundleBudget({
			name: "marked-extension",
			present: EXTENSION_TEXTS,
			source: EXTENSION_ENTRY_SOURCE,
			target: "bun",
			define: { __CRUST_BUILT__: "true" },
			// A hook without binding does not need the structured-input parser.
			absent: ['"inherited","toJSON"', "Expected an occurrence array", "after omitted argument"],
		});
		const result = spawnSync("bun", [path, "--tag", "observed"], {
			encoding: "utf8",
			timeout: 30_000,
		});
		expect(result.stderr).toBe("");
		expect(result.stdout).toBe("observed\naction ran\n");
	});
});
