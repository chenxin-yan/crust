/**
 * @module-tag windows
 * @module-tag macos
 */
// Host artifact acceptance: public build -> npm pack -> npm install -> execute
// for the Node package and Bun binary modes, on this host only
// (no cross-target builds), so it runs natively on Linux, macOS, and Windows.
// Each app is a real Crust command with a bundled application dependency and a
// crust.include asset, built from published-style installed dependencies, and
// run from an unrelated cwd after its source project is deleted. Missing tools
// or unbuilt workspace dists fail the tests instead of skipping them.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { ArtifactKind } from "../../src/artifact-kinds.ts";
import { buildCommand } from "../../src/commands/build.ts";
import { readPublishManifest } from "../../src/publish.ts";
import type { BuildRuntime } from "../../src/targets.ts";
import { reapBoundedProcesses, runBoundedProcess } from "../support/bounded-process.ts";
import {
	defined,
	hostTarget,
	lastLine,
	packageVersion,
	readJsonObject,
	requireTool,
	workspaceClosure,
} from "../support/helpers.ts";

// Shared by every mode: dispatch (required arg + flag), a bare-specifier
// dependency that exists only in the source project, and a shipped asset.
// Global process keeps Bun's PUBLIC_* inlining (it rewrites only the global
// \`process.env.X\`).
const ENTRY = `import { readFileSync } from "node:fs";
import { defineCommand, execute, artifactPath } from "crustjs";
import { punctuation } from "fixture-punctuation";

const runtime = process.versions.bun
	? "bun " + process.versions.bun
	: "node " + process.versions.node;
await execute(defineCommand("greet", { version: "0.1.0" })
	.args({ name: "name", type: "string", required: true })
	.flags({ shout: { type: "boolean" } })
	.action(({ args, flags, stdout }) => {
		const greeting = "hello " + args.name + punctuation;
		stdout(JSON.stringify({
			greeting: flags.shout ? greeting.toUpperCase() : greeting,
			runtime,
			asset: readFileSync(artifactPath("assets/greeting.txt"), "utf8").trim(),
			publicMessage: process.env.PUBLIC_MESSAGE ?? null,
			secretMessage: process.env.SECRET_MESSAGE ?? null,
		}));
	}));
`;

// Created in beforeAll, not at collection, so a filtered-out run creates nothing.
// Real path: macOS tmpdir is a symlink; Windows may report an 8.3 short name.
let root = "";
let elsewhere = "";
let coreVersion = "";
/** Packed tarballs of the framework, its runtime dependencies and `fixture-punctuation`. */
const tarballs: Record<string, string> = {};

async function run(command: string, args: ReadonlyArray<string>, cwd: string, timeout = 60_000) {
	const result = await runBoundedProcess(command, args, { cwd, timeout });
	expect(result.exitCode, `${command} ${args.join(" ")}\n${result.stderr}`).toBe(0);
	return result;
}

/** Relative with forward slashes: npm accepts it on every OS. */
function fileSpec(from: string, tarball: string): string {
	return `file:${relative(from, tarball).replaceAll("\\", "/")}`;
}

async function npmPack(dir: string, destination: string): Promise<string> {
	mkdirSync(destination, { recursive: true });
	const packed = await run(
		requireTool("npm"),
		["pack", dir, "--pack-destination", destination],
		dir,
	);
	return join(destination, lastLine(packed.stdout));
}

async function npmInstall(dir: string, dependencies: Record<string, string>): Promise<void> {
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "install-only", dependencies }));
	// --legacy-peer-deps: core's typescript peer is not needed and not offline.
	await run(
		requireTool("npm"),
		["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", "--legacy-peer-deps"],
		dir,
	);
}

/**
 * Writes the app into `<root>/<mode>/project` with Crust and the fixture
 * dependency installed from tarballs, then builds it. Returns the project dir,
 * the build stdout, and the staged manifest.
 */
async function buildProject(
	mode: string,
	crust: { runtime: BuildRuntime; artifact: ArtifactKind },
	argv: ReadonlyArray<string>,
	files: Record<string, string> = {},
) {
	const project = join(root, mode, "project");
	mkdirSync(join(project, "src"), { recursive: true });
	mkdirSync(join(project, "assets"));
	writeFileSync(join(project, "assets", "greeting.txt"), "hello from assets\n");
	writeFileSync(join(project, "src", "greet.ts"), ENTRY);
	for (const [name, content] of Object.entries(files)) {
		writeFileSync(join(project, name), content);
	}
	await npmInstall(
		project,
		Object.fromEntries(
			Object.entries(tarballs).map(([name, path]) => [name, fileSpec(project, path)]),
		),
	);
	// As if installed from the registry.
	writeFileSync(
		join(project, "package.json"),
		JSON.stringify({
			name: `@crust-fixture/${mode}`,
			version: "0.1.0",
			type: "module",
			bin: { greet: "src/greet.ts" },
			crust: { include: ["assets"], ...crust },
			dependencies: { crustjs: `^${coreVersion}`, "fixture-punctuation": "^1.0.0" },
		}),
	);
	const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
	let result: Awaited<ReturnType<typeof captureExecute>>;
	try {
		result = await captureExecute(defineCommand("test").add(buildCommand), [
			"build",
			"--no-typecheck",
			...argv,
		]);
	} finally {
		cwd.mockRestore();
	}
	expect(result.exitCode, result.stderr).toBe(0);
	const manifest = readPublishManifest(join(project, ".crust"));
	return { project, stdout: result.stdout, manifest };
}

/** Packs every staged package, installs them into a fresh consumer with npm, and deletes the project. */
async function installStaged(
	mode: string,
	project: string,
	manifest: ReturnType<typeof readPublishManifest>,
) {
	const packs = join(root, mode, "packs");
	const consumer = join(root, mode, "consumer");
	mkdirSync(consumer);
	const dependencies: Record<string, string> = {};
	for (const dir of ["root", ...manifest.packages.map((pkg) => pkg.dir)]) {
		const staged = join(project, ".crust", dir);
		const { name } = readJsonObject(join(staged, "package.json"));
		if (typeof name !== "string") {
			throw new Error(`${staged} names no package`);
		}
		dependencies[name] = fileSpec(consumer, await npmPack(staged, packs));
	}
	await npmInstall(consumer, dependencies);
	// Neither the source project, its node_modules, nor its build output is needed any more.
	rmSync(project, { recursive: true, force: true });
	return consumer;
}

/** Runs the command from the unrelated cwd and returns its parsed JSON output. */
async function greet(command: string, args: ReadonlyArray<string>) {
	const result = await runBoundedProcess(command, [...args, "world", "--shout"], {
		cwd: elsewhere,
		timeout: 60_000,
	});
	expect(result.exitCode, result.stderr).toBe(0);
	return JSON.parse(result.stdout.trim()) as unknown;
}

/** Core's dispatch error path inside the shipped bundle. */
async function expectUnknownFlag(command: string, args: ReadonlyArray<string>) {
	const result = await runBoundedProcess(command, [...args, "--definitely-not-a-flag"], {
		cwd: elsewhere,
		timeout: 60_000,
	});
	expect(result.exitCode).toBe(2);
	expect(result.stderr).toContain("Unknown flag");
}

async function toolVersion(command: string, pattern: RegExp): Promise<string> {
	const { stdout } = await run(requireTool(command), ["--version"], root, 10_000);
	const match = defined(pattern.exec(stdout), `a version in what ${command} --version printed`);
	return defined(match[1], `a version group in ${pattern}`);
}

afterEach(reapBoundedProcesses);

describe("host artifact acceptance", () => {
	beforeAll(async () => {
		root = join(
			realpathSync.native(tmpdir()),
			`crust-host-artifacts-${randomBytes(6).toString("hex")}`,
		);
		const libPacks = join(root, "lib-packs");
		elsewhere = join(root, "elsewhere");
		mkdirSync(elsewhere, { recursive: true });
		mkdirSync(libPacks);
		for (const { name, dir } of workspaceClosure(["crustjs"])) {
			// Fail, not skip: CI must build the workspace dists before this suite.
			statSync(join(dir, "dist"));
			if (name === "crustjs") {
				coreVersion = packageVersion(dir);
			}
			// pnpm rewrites workspace ranges as on publish.
			const packed = await run(
				requireTool("pnpm"),
				["pack", "--ignore-scripts", "--pack-destination", libPacks],
				dir,
			);
			tarballs[name] = resolve(libPacks, lastLine(packed.stdout));
		}
		const dependency = join(root, "fixture-punctuation");
		mkdirSync(dependency);
		writeFileSync(
			join(dependency, "package.json"),
			JSON.stringify({
				name: "fixture-punctuation",
				version: "1.0.0",
				type: "module",
				exports: "./index.js",
			}),
		);
		writeFileSync(join(dependency, "index.js"), 'export const punctuation = "!";\n');
		tarballs["fixture-punctuation"] = await npmPack(dependency, libPacks);
	}, 120_000);

	afterAll(async () => {
		await reapBoundedProcesses();
		if (root) {
			// Windows can briefly retain a lock on a just-exited executable.
			rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
		}
	});

	it("Node package: installed CLI runs under Node with PUBLIC_* env-file values only", async () => {
		const node = requireTool("node");
		const { project, stdout, manifest } = await buildProject(
			"node-package",
			{ runtime: "node", artifact: "package" },
			["--env-file", ".env.build"],
			{
				".env.build":
					"PUBLIC_MESSAGE=hello-from-build\nSECRET_MESSAGE=fixture-only-do-not-inline\n",
			},
		);
		expect(stdout).toContain("· node package");
		expect(manifest).toMatchObject({
			runtime: "node",
			artifact: "package",
			packages: [],
			publishOrder: ["root"],
		});
		expect(manifest).not.toHaveProperty("embeddedRuntimeVersion");
		const stagedRoot = join(project, ".crust", "root");
		const stagedPackageJson = readJsonObject(join(stagedRoot, "package.json"));
		expect(stagedPackageJson).toMatchObject({
			bin: { greet: "bin/greet.js" },
			files: ["bin", "assets"],
		});
		expect(stagedPackageJson).not.toHaveProperty("dependencies");
		const bundlePath = join(stagedRoot, "bin", "greet.js");
		// With a code cache, greet.js launches the application bundle beside it.
		const bundle = ["greet.js", ...(manifest.root.beside ?? [])]
			.map((file) => readFileSync(join(stagedRoot, "bin", file), "utf8"))
			.join("\n");
		expect(bundle.startsWith("#!/usr/bin/env node\n")).toBe(true);
		// Windows records no execute permission.
		expect((statSync(bundlePath).mode & 0o111) !== 0).toBe(process.platform !== "win32");
		// The marker is folded at build time, not looked up when the CLI runs.
		expect(bundle).not.toContain("__CRUST_BUILT__");
		// Definition checks ran when the build took its snapshot and are compiled out of the bundle.
		for (const message of [
			"collides with existing flag",
			"is already registered on this command",
			'must not start with "no-"',
			"must be one character",
			"may reuse a parent's flag spelling",
		]) {
			expect(bundle).not.toContain(message);
		}
		expect(bundle).not.toContain("fixture-only-do-not-inline");

		const nodeVersion = await toolVersion("node", /^v(\S+)/);
		const consumer = await installStaged("node-package", project, manifest);
		// npm's .bin shim: a symlink on POSIX, `greet.cmd` on Windows.
		const bin = join(
			consumer,
			"node_modules",
			".bin",
			process.platform === "win32" ? "greet.cmd" : "greet",
		);
		expect(await greet(bin, [])).toEqual({
			greeting: "HELLO WORLD!",
			runtime: `node ${nodeVersion}`,
			asset: "hello from assets",
			publicMessage: "hello-from-build",
			secretMessage: null,
		});
		await expectUnknownFlag(bin, []);
		// Same installed bundle through the consumer's node, as a package-manager-free entry.
		const installedBundle = join(consumer, "node_modules", "@crust-fixture", "node-package");
		expect(await greet(node, [join(installedBundle, "bin", "greet.js")])).toMatchObject({
			greeting: "HELLO WORLD!",
			asset: "hello from assets",
		});
	}, 180_000);

	// The installed binary, started on its own and through the root launcher.
	it("Bun binary: installed native binary and root launcher run with the embedded runtime", async () => {
		const node = requireTool("node");
		const runtimeVersion = await toolVersion("bun", /^(\S+)/);
		const target = hostTarget();
		if (!target) {
			throw new Error(`Unsupported bun host: ${process.platform}-${process.arch}`);
		}
		const { project, stdout, manifest } = await buildProject(
			"bun-binary",
			{ runtime: "bun", artifact: "binary" },
			[],
		);
		expect(stdout).toContain("· bun binary");
		const platform = defined(manifest.packages[0], "a staged platform package");
		expect(manifest).toMatchObject({
			runtime: "bun",
			artifact: "binary",
			embeddedRuntimeVersion: runtimeVersion,
			publishOrder: [platform.dir, "root"],
		});
		expect(manifest.packages).toHaveLength(1);
		const expected = {
			greeting: "HELLO WORLD!",
			runtime: `bun ${runtimeVersion}`,
			asset: "hello from assets",
			publicMessage: null,
			secretMessage: null,
		};
		// In place, as a project's `start` script runs it: the launcher finds the sibling stage.
		expect(await greet(node, [join(project, ".crust", "root", "bin", "greet.js")])).toEqual(
			expected,
		);

		const consumer = await installStaged("bun-binary", project, manifest);
		const platformDir = join(consumer, "node_modules", platform.name);
		// The platform package provides no command: only the root's launcher is on PATH.
		expect(readJsonObject(join(platformDir, "package.json"))).not.toHaveProperty("bin");
		const platformBin = defined(platform.bins.greet, "the platform package's greet binary");
		expect(platformBin).toBe(`bin/greet-${target}${process.platform === "win32" ? ".exe" : ""}`);
		const binary = join(platformDir, platformBin);
		const launcher = join(
			consumer,
			"node_modules",
			"@crust-fixture",
			"bun-binary",
			"bin",
			"greet.js",
		);
		expect(await greet(binary, [])).toEqual(expected);
		expect(await greet(node, [launcher])).toEqual(expected);
		await expectUnknownFlag(binary, []);
		await expectUnknownFlag(node, [launcher]);
	}, 240_000);
});
