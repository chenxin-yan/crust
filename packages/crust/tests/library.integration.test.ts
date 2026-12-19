import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkPackage, createPackageFromTarballData } from "@arethetypeswrong/core";
import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { publint } from "publint";
import { formatMessage } from "publint/utils";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import crustPackage from "../package.json";
import { build } from "../src/index.ts";
import { BUN_TARGETS, NODE_TARGETS } from "../src/targets.ts";
import { reapBoundedProcesses, runBoundedProcess } from "./bounded-process.ts";
import {
	hostTarget,
	isJsonArray,
	linkFramework,
	readJsonObject,
	requireHostTarget,
	requireTool,
} from "./helpers.ts";

/** Exercise the same staged Node package that the release job packs. */
const packageDir = resolve(import.meta.dirname, "..");
const repoRoot = resolve(packageDir, "..", "..");
const corePath = fileURLToPath(import.meta.resolve("crustjs"));
const host = hostTarget();
const nodePath = which("node");

const root = mkdtempSync(join(tmpdir(), "crust-library-"));
const stagedRoot = join(packageDir, ".crust", "root");
const consumer = join(root, "consumer");
const app = join(root, "app");
let tarball: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
	if (host === null) {
		throw new Error("This test compiles for the host, which has no Bun target.");
	}
	if (!nodePath) {
		throw new Error("This test runs the published library under node, which is not on PATH.");
	}

	const pack = await runBoundedProcess(requireTool("bun"), ["pm", "pack", "--destination", root], {
		cwd: stagedRoot,
		timeout: 50_000,
	});
	if (pack.exitCode !== 0) {
		throw new Error(pack.stderr);
	}
	const tgz = readdirSync(root).find((name) => name.endsWith(".tgz"));
	if (!tgz) {
		throw new Error(`bun pm pack wrote no tarball to ${root}`);
	}
	tarball = new Uint8Array(readFileSync(join(root, tgz)));

	// A packaged consumer: the staged root beside the framework peer it declares.
	linkFramework(consumer);
	cpSync(stagedRoot, join(consumer, "node_modules", crustPackage.name), { recursive: true });
	writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module" }));
}, 60_000);

afterEach(reapBoundedProcesses);

// beforeAll's children are reaped before the fixture root goes.
afterAll(async () => {
	await reapBoundedProcesses();
	rmSync(root, { recursive: true, force: true });
});

describe("carried CommonJS exports", () => {
	it("rejects an unscoped .js export without a source type", async () => {
		const project = join(root, "commonjs");
		mkdirSync(join(project, "dist", "nested"), { recursive: true });
		mkdirSync(join(project, "src"));
		writeFileSync(join(project, "src", "cli.ts"), 'console.log("cli works");\n');
		writeFileSync(join(project, "dist", "nested", "index.js"), "module.exports = { value: 1 };\n");
		const pkg = {
			name: "commonjs-cli",
			version: "0.1.0",
			bin: { "commonjs-cli": "src/cli.ts" },
			crust: { runtime: "node", artifact: "package", include: ["dist"] },
			exports: "./dist/nested/index.js",
		};
		writeFileSync(join(project, "package.json"), JSON.stringify(pkg));
		const consume = 'import lib from "commonjs-cli"; console.log(lib.value);';
		const before = await runBoundedProcess(
			requireTool("node"),
			["--input-type=module", "-e", consume],
			{
				cwd: project,
				timeout: 4000,
			},
		);
		expect(before.exitCode, before.stderr).toBe(0);
		expect(before.stdout.trim()).toBe("1");

		await expect(build({ cwd: project, validate: false, typecheck: false })).rejects.toThrow(
			"would change module format",
		);
		expect(existsSync(join(project, ".crust", "manifest.json"))).toBe(false);
		writeFileSync(join(project, "dist", "index.d.ts"), "declare const value: 1; export = value;\n");
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({ ...pkg, exports: { types: "./dist/index.d.ts", default: pkg.exports } }),
		);
		await expect(build({ cwd: project, validate: false, typecheck: false })).rejects.toThrow(
			'target "./dist/index.d.ts"',
		);

		// An included package scope preserves CommonJS without changing the ESM CLI scope.
		writeFileSync(join(project, "dist", "package.json"), JSON.stringify({ type: "commonjs" }));
		await build({ cwd: project, validate: false, typecheck: false });
		const staged = join(project, ".crust", "root");
		const after = await runBoundedProcess(
			requireTool("node"),
			["--input-type=module", "-e", consume],
			{
				cwd: staged,
				timeout: 4000,
			},
		);
		expect(after.exitCode, after.stderr).toBe(0);
		expect(after.stdout).toBe(before.stdout);
		const cli = await runBoundedProcess(requireTool("node"), ["bin/commonjs-cli.js"], {
			cwd: staged,
			timeout: 4000,
		});
		expect(cli.exitCode, cli.stderr).toBe(0);
		expect(cli.stdout.trim()).toBe("cli works");

		// An explicit extension is the alternative when there is no nested package scope.
		rmSync(join(project, "dist", "package.json"));
		writeFileSync(join(project, "dist", "index.cjs"), "module.exports = { value: 1 };\n");
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({ ...pkg, exports: "./dist/index.cjs" }),
		);
		await build({ cwd: project, validate: false, typecheck: false });
		const explicit = await runBoundedProcess(
			requireTool("node"),
			["--input-type=module", "-e", consume],
			{
				cwd: staged,
				timeout: 4000,
			},
		);
		expect(explicit.exitCode, explicit.stderr).toBe(0);
		expect(explicit.stdout).toBe(before.stdout);
	});
});

describe("published @crustjs/cli library", () => {
	it("keeps BuildReport's core identity: types import crustjs instead of inlining its brands", async () => {
		const dts = readFileSync(join(stagedRoot, "dist", "index.d.ts"), "utf8");
		expect(dts).toMatch(/from "crustjs"/);
		expect(dts).not.toContain("unique symbol");

		writeFileSync(
			join(consumer, "reports.ts"),
			`import type { BuildReport as CoreReport } from "crustjs";
import type { BuildReport as CrustReport, BuildResult } from "@crustjs/cli";

declare const fromCore: CoreReport;
declare const fromCrust: CrustReport;
declare const result: BuildResult;
export const coreAcceptsCrust: CoreReport = fromCrust;
export const crustAcceptsCore: CrustReport = fromCore;
export const coreAcceptsResult: CoreReport | undefined = result.reports?.["cli"];
`,
		);
		const tsc = await runBoundedProcess(
			join(repoRoot, "node_modules", ".bin", "tsc"),
			[
				"--noEmit",
				"--strict",
				"--module",
				"nodenext",
				"--moduleResolution",
				"nodenext",
				"--skipLibCheck",
				"reports.ts",
			],
			{ cwd: consumer, timeout: 50_000 },
		);
		expect(tsc.exitCode, tsc.stdout + tsc.stderr).toBe(0);
	}, 60_000);

	it("serves @crustjs/cli/metadata with the target names, the tsdown pins and the npm name check of this package", async () => {
		writeFileSync(
			join(consumer, "metadata.mjs"),
			`import { BUN_TARGET_NAMES, isNewNpmPackageName, NODE_BINARY_BACKEND, NODE_TARGET_NAMES } from "@crustjs/cli/metadata";
const npmNames = ["my-cli", "MyCLI", "http"].map(isNewNpmPackageName);
console.log(JSON.stringify({ BUN_TARGET_NAMES, NODE_BINARY_BACKEND, NODE_TARGET_NAMES, npmNames }));
`,
		);
		const result = await runBoundedProcess(requireTool("node"), ["metadata.mjs"], {
			cwd: consumer,
			timeout: 30_000,
		});
		expect(result.exitCode, result.stderr).toBe(0);
		expect(parseJsonText(result.stdout)).toEqual({
			BUN_TARGET_NAMES: BUN_TARGETS.targets,
			NODE_BINARY_BACKEND: {
				tsdown: crustPackage.devDependencies.tsdown,
				"@tsdown/exe": crustPackage.devDependencies["@tsdown/exe"],
			},
			NODE_TARGET_NAMES: NODE_TARGETS.targets,
			npmNames: [true, false, false],
		});
	});

	it("passes publint", async () => {
		// The tarball is the virtual file system; its root is the package directory.
		const { messages, pkg } = await publint({
			pack: { tarball: tarball.buffer },
			level: "warning",
		});
		expect(messages.map((message) => formatMessage(message, pkg))).toEqual([]);
	});

	it("passes attw for ESM consumers", async () => {
		const result = await checkPackage(createPackageFromTarballData(tarball));
		if (result.types === false) {
			throw new Error("Package has no types");
		}
		const problems = result.problems.filter(
			(problem) =>
				!("resolutionKind" in problem) ||
				!["node10", "node16-cjs"].includes(problem.resolutionKind),
		);
		expect(problems).toEqual([]);
		expect(result.entrypoints["."]?.resolutions["node16-esm"].resolution?.fileName).toContain(
			"dist/index.d.ts",
		);
	});

	it("builds a Crust app from node through the installed package, silently unless onLog is given", async () => {
		mkdirSync(join(app, "src"), { recursive: true });
		writeFileSync(
			join(app, "package.json"),
			JSON.stringify({ name: "installed-app", version: "0.1.0" }),
		);
		writeFileSync(
			join(app, "src", "cli.ts"),
			`import { Crust, execute, defineExtension } from ${JSON.stringify(corePath)};\n` +
				`const hook = defineExtension("hook").build(() => [{ path: "man/installed-app.1", content: ".Dd" }]);\n` +
				`await execute(new Crust("installed-app").extend(hook).action(({ stdout }) => stdout("hello from installed-app")));\n`,
		);

		writeFileSync(
			join(consumer, "release.mjs"),
			`import { writeFileSync } from "node:fs";
import { build } from "@crustjs/cli";

const [cwd, resultPath, withLog] = process.argv.slice(2);
const logged = [];
const result = await build({
	cwd,
	artifact: "binary",
	typecheck: false,
	...(withLog ? { onLog: (line, stream) => logged.push([line, stream]) } : {}),
});
writeFileSync(resultPath, JSON.stringify({ ...result, logged }));
`,
		);

		const silent = await runBoundedProcess(
			requireTool("node"),
			["release.mjs", app, join(root, "silent.json")],
			{
				cwd: consumer,
				timeout: 100_000,
			},
		);
		expect(silent.exitCode, silent.stderr).toBe(0);
		expect(silent.stdout).toBe("");
		expect(silent.stderr).toBe("");

		const resultPath = join(root, "result.json");
		const logged = await runBoundedProcess(
			requireTool("node"),
			["release.mjs", app, resultPath, "log"],
			{
				cwd: consumer,
				timeout: 100_000,
			},
		);
		expect(logged.exitCode, logged.stderr).toBe(0);
		// `build()`'s result beside each line and stream `onLog` received.
		const { stageDir, artifacts, reports, logged: lines } = readJsonObject(resultPath);
		if (
			!isJsonArray(artifacts) ||
			!artifacts.every(isJsonObject) ||
			!isJsonArray(lines) ||
			!lines.every(isStringArray)
		) {
			throw new Error(`release.mjs wrote no artifacts or logged lines to ${resultPath}`);
		}
		const target = requireHostTarget();
		const alias = BUN_TARGETS.info[target].alias;
		const executablePath = join(
			app,
			".crust",
			alias,
			"bin",
			`installed-app-${target}${target.includes("windows") ? ".exe" : ""}`,
		);
		const executable = artifacts.find((artifact) => artifact.kind === "executable");
		expect(stageDir).toBe(join(app, ".crust"));
		expect(executable).toEqual({
			kind: "executable",
			path: executablePath,
			command: "installed-app",
			target,
		});
		expect(reports).toEqual({
			"installed-app": {
				extensions: [{ id: "hook", files: ["man/installed-app.1"] }],
			},
		});
		expect(existsSync(join(app, ".crust", "root", "man", "installed-app.1"))).toBe(true);
		expect(lines.map(([line]) => line).join("\n")).toContain("✓ Snapshot     installed-app");
		expect(lines.every(([, stream]) => stream === "stdout")).toBe(true);

		const run = await runBoundedProcess(executablePath, [], { cwd: app, timeout: 100_000 });
		expect(run.exitCode, run.stderr).toBe(0);
		expect(run.stdout.trim()).toBe("hello from installed-app");
	}, 120_000);
});
