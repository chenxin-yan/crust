/**
 * @module-tag windows
 * @module-tag macos
 */
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import type { JsonObject } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { getCachedBinaryPath } from "@tsdown/exe";
import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { buildCommand } from "../../src/commands/build.ts";
import {
	nodeExeTarget,
	provisionNodeExeTargets,
	resolveNodeBinaryCompiler,
} from "../../src/node-exe.ts";
import { hostTarget, NODE_TARGETS } from "../../src/targets.ts";
import type { TargetInfo } from "../../src/targets.ts";
import { reapBoundedProcesses, runBoundedProcess } from "../support/bounded-process.ts";
import {
	defined,
	lastLine,
	linkNodeExeBackend,
	readJsonObject,
	requireSeaNodeBinDir,
	requireTool,
	seaNodeBinDir,
	withPathPrefix,
} from "../support/helpers.ts";

// Public `crust build` of Node standalone binaries with the selected external
// Node (see seaNodeBinDir) -> npm pack -> install -> execute: direct binaries
// run from an unrelated directory without Node on PATH after the project's
// node_modules is gone; the npm launcher keeps its own Node prerequisite.
const seaNodeDir = seaNodeBinDir();
const host = hostTarget(NODE_TARGETS);
const consumerNode = which("node");
const npm = which("npm");
const exe = process.platform === "win32" ? ".exe" : "";
const coreDist = fileURLToPath(import.meta.resolve("crustjs"));
const extensionsDist = fileURLToPath(import.meta.resolve("crustjs/extensions"));

const root = mkdtempSync(join(tmpdir(), "crust-node-exe-"));
const project = join(root, "project");
const stageDir = join(project, ".crust");
const packDir = join(root, "packs");
const consumer = join(root, "consumer");
const elsewhere = join(root, "elsewhere");
const emptyBin = join(root, "empty-bin");
/** The root package's command as npm installs it in the consumer. */
const launcher = join(consumer, "node_modules", "@scope", "node-exe", "bin", "greet.js");
const packageJson = {
	name: "@scope/node-exe",
	version: "0.1.0",
	type: "module",
	bin: { greet: "src/greet.ts", admin: "src/admin.cjs" },
	crust: { runtime: "node", artifact: "binary", include: ["assets"] },
	// The builder Node must satisfy both this range and tsdown's own requirements.
	engines: { node: ">=22" },
	dependencies: { "esm-dep": "1.0.0", "cjs-dep": "1.0.0" },
};
let nodeVersion: string;
let hostBuild: Awaited<ReturnType<typeof crustBuild>>;
let rootTarball: string;
let platformTarball: string;

/** This machine's Node target; the suite is skipped without one. */
function hostNodeTarget() {
	return defined(host, "a Node target for this host");
}

function writeFile(path: string, content: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

/** `crust build` in the project with the selected Node first on PATH. */
async function crustBuild(argv: Array<string>) {
	const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
	try {
		return await withPathPrefix(requireSeaNodeBinDir(), () =>
			captureExecute(defineCommand("test").add(buildCommand), ["build", "--no-typecheck", ...argv]),
		);
	} finally {
		cwd.mockRestore();
	}
}

/** A consumer dependency spec: relative with forward slashes, which npm accepts on every OS. */
async function pack(dir: string): Promise<string> {
	// Each command embeds Node; allow time to compress both runtimes on slower CI runners.
	const packed = await runBoundedProcess(requireTool("npm"), ["pack", dir], {
		cwd: packDir,
		timeout: 120_000,
	});
	expect(packed.exitCode, packed.stderr).toBe(0);
	return `file:../packs/${lastLine(packed.stdout)}`;
}

/** Runs a file with nothing, not even Node, on PATH. */
function runWithoutNode(path: string, args: Array<string>, env: NodeJS.ProcessEnv = {}) {
	const bare: NodeJS.ProcessEnv = { PATH: emptyBin };
	if (process.platform === "win32") {
		bare.SystemRoot = process.env.SystemRoot;
	}
	return runBoundedProcess(path, args, {
		cwd: elsewhere,
		env: { ...bare, ...env },
		timeout: 20_000,
	});
}

beforeAll(async () => {
	if (seaNodeDir === null || host === null || npm === null) {
		return;
	}
	for (const dir of [packDir, consumer, elsewhere, emptyBin]) {
		mkdirSync(dir, { recursive: true });
	}
	nodeVersion = (
		await runBoundedProcess(join(seaNodeDir, `node${exe}`), ["--version"], { timeout: 10_000 })
	).stdout
		.trim()
		.replace(/^v/, "");
	writeFile(join(project, "package.json"), JSON.stringify(packageJson));
	linkNodeExeBackend(project);
	writeFile(join(project, "assets", "greeting.txt"), "hello from assets\n");
	writeFile(
		join(project, "node_modules", "esm-dep", "package.json"),
		JSON.stringify({ name: "esm-dep", version: "1.0.0", type: "module", exports: "./index.js" }),
	);
	writeFile(join(project, "node_modules", "esm-dep", "index.js"), 'export const mark = "!";\n');
	writeFile(
		join(project, "node_modules", "cjs-dep", "package.json"),
		JSON.stringify({ name: "cjs-dep", version: "1.0.0", main: "index.js" }),
	);
	writeFile(
		join(project, "node_modules", "cjs-dep", "index.js"),
		'const path = require("node:path");\nif (require.main === module) console.log("CJS DEP RAN AS MAIN");\nmodule.exports = { dirnameType: () => typeof __dirname, sep: path.sep };\n',
	);
	writeFile(
		join(project, ".env.build"),
		"PUBLIC_HOST=file.example\nPUBLIC_ORIGIN=https://$PUBLIC_HOST\nPUBLIC_REGION=file\nSECRET_TOKEN=do-not-embed\n",
	);
	// Bun's precedence, then expansion: the later file wins PUBLIC_HOST, the environment PUBLIC_REGION.
	writeFile(join(project, ".env.local"), "PUBLIC_HOST=later.example\n");
	writeFile(
		join(project, "src", "helper.ts"),
		'if (import.meta.main) console.log("HELPER RAN AS MAIN");\nexport const helper = "imported";\n',
	);
	// Real Crust commands: an Extension build hook generates man/, crust.include
	// ships assets/, and both resolve next to the executable.
	writeFile(
		join(project, "src", "greet.ts"),
		`import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineCommand, execute, defineExtension, artifactPath } from ${JSON.stringify(coreDist)};
import { help } from ${JSON.stringify(extensionsDist)};
import { mark } from "esm-dep";
import cjs from "cjs-dep";
import { helper } from "./helper.ts";
const { sep } = await import("node:path");
const man = defineExtension("man").build(() => [{ path: "man/greet.1", content: ".Dd" }]);
// Only this module is main: helper.ts and cjs-dep guard main-only output.
if (import.meta.main) await execute(defineCommand("greet", { description: "Greets from a Node binary" })
	.extend(man, help())
	.args({ name: "name", type: "string", required: true })
	.flags({ shout: { type: "boolean" } })
	.action(async ({ args, flags, stdout, stderr }) => {
		await new Promise((done) => setTimeout(done, 5));
		const greeting = \`hello \${args.name}\${mark}\`;
		stderr("to stderr");
		stdout(JSON.stringify({
			greeting: flags.shout ? greeting.toUpperCase() : greeting,
			node: process.version,
			bun: process.versions.bun ?? null,
			sea: process.getBuiltinModule("node:sea")?.isSea() ?? false,
			origin: process.env.PUBLIC_ORIGIN ?? null,
			region: process.env.PUBLIC_REGION ?? null,
			release: process.env.GREET_RELEASE ?? "dev",
			secret: process.env.SECRET_TOKEN ?? null,
			helper,
			cjs: [cjs.dirnameType(), cjs.sep],
			dynamicImport: sep,
			asset: readFileSync(join(artifactPath("assets"), "greeting.txt"), "utf8").trim(),
			man: readFileSync(join(artifactPath("man"), "greet.1"), "utf8"),
		}));
	}));
`,
	);
	writeFile(
		join(project, "src", "admin.cjs"),
		`const { defineCommand, execute } = require(${JSON.stringify(coreDist)});
if (require.main === module) {
	execute(defineCommand("admin").action(({ stdout, exitCode }) => {
		stdout("admin ran");
		exitCode(3);
	}));
}
`,
	);

	process.env.PUBLIC_REGION = "environment";
	try {
		hostBuild = await crustBuild([
			"--env-file",
			".env.build",
			"--env-file",
			".env.local",
			"--define",
			"process.env.GREET_RELEASE=1.2.3",
		]);
	} finally {
		delete process.env.PUBLIC_REGION;
	}
	if (hostBuild.exitCode !== 0) {
		throw new Error(hostBuild.stderr);
	}
	const alias = NODE_TARGETS.info[host].alias;
	rootTarball = await pack(join(stageDir, "root"));
	platformTarball = await pack(join(stageDir, alias));
}, 300_000);

afterEach(reapBoundedProcesses);

afterAll(async () => {
	await reapBoundedProcesses();
	rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
});

describe.skipIf(seaNodeDir === null || host === null || npm === null)(
	"Node standalone binary",
	() => {
		it("stages every command for the host with the selected Node's version", () => {
			const nodePath = join(requireSeaNodeBinDir(), `node${exe}`);
			expect(hostBuild.stdout).toContain("· node binary");
			const compilerLine = `✓ Compiler     node ${nodeVersion} (${nodePath})`;
			// On Windows, PATH lookup can preserve PATHEXT's uppercase .EXE spelling.
			const [printed, expected] =
				process.platform === "win32"
					? [hostBuild.stdout.toLowerCase(), compilerLine.toLowerCase()]
					: [hostBuild.stdout, compilerLine];
			expect(printed).toContain(expected);
			const { alias, os, cpu, libc }: TargetInfo = NODE_TARGETS.info[hostNodeTarget()];
			const bins = { greet: `bin/greet-${host}${exe}`, admin: `bin/admin-${host}${exe}` };
			const platform: JsonObject = {
				target: alias,
				name: `@scope/node-exe-${alias}`,
				os,
				cpu,
				bins,
			};
			if (libc) {
				platform.libc = libc;
			}
			const manifest = readJsonObject(join(stageDir, "manifest.json"));
			expect(manifest).toMatchObject({
				runtime: "node",
				artifact: "binary",
				embeddedRuntimeVersion: nodeVersion,
				root: { name: "@scope/node-exe", bins: ["greet", "admin"] },
				packages: [platform],
				publishOrder: [alias, "root"],
			});
			// Command Snapshots ran for both commands (under Bun) before tsdown built them.
			expect(Object.keys(manifest.build ?? {})).toEqual(["greet", "admin"]);

			const rootPackage = readJsonObject(join(stageDir, "root", "package.json"));
			expect(rootPackage).toMatchObject({
				bin: { greet: "bin/greet.js", admin: "bin/admin.js" },
				optionalDependencies: { [`@scope/node-exe-${alias}`]: "0.1.0" },
			});
			// Dependencies are bundled, and engines.node constrained the builder, not the users:
			// only the root's launcher needs a Node, one with execve.
			const platformPackage = readJsonObject(join(stageDir, alias, "package.json"));
			for (const staged of [rootPackage, platformPackage]) {
				expect(staged).not.toHaveProperty("dependencies");
			}
			expect(rootPackage.engines).toEqual({ node: ">=24" });
			expect(platformPackage).not.toHaveProperty("engines");
			for (const bin of Object.values(bins)) {
				expect(existsSync(join(stageDir, alias, bin))).toBe(true);
			}
			expect(readFileSync(join(stageDir, alias, bins.greet)).includes("do-not-embed")).toBe(false);
		});

		it("provisions every target before staging, keeping the previous stage without an unpacking tool", async () => {
			// A cold tsdown cache forces a real download and unpack of the host
			// target's Node. Linux: tar without xz, as observed on a real host;
			// elsewhere no tar at all. Don't expose other tools from Bun's directory.
			const cache = mkdtempSync(join(root, "tsdown-cache-"));
			const tools = mkdtempSync(join(root, "tools-"));
			copyFileSync(requireTool("bun"), join(tools, `bun${exe}`));
			const missingTool = process.platform === "linux" ? "xz" : "tar";
			if (process.platform === "linux") {
				symlinkSync(realpathSync(requireTool("tar")), join(tools, "tar"));
			}
			writeFileSync(join(stageDir, "kept.txt"), "kept\n");
			const manifest = readFileSync(join(stageDir, "manifest.json"), "utf8");
			const env = {
				PATH: [seaNodeDir, tools].join(delimiter),
				XDG_CACHE_HOME: cache,
				LOCALAPPDATA: cache,
				HOME: cache,
			};
			const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
			Object.assign(process.env, env);
			const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
			let result: Awaited<ReturnType<typeof crustBuild>>;
			try {
				result = await captureExecute(defineCommand("test").add(buildCommand), [
					"build",
					"--no-validate",
					"--no-typecheck",
				]);
			} finally {
				cwd.mockRestore();
				for (const [key, value] of Object.entries(saved)) {
					if (value === undefined) {
						delete process.env[key];
					} else {
						process.env[key] = value;
					}
				}
			}
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain(`Could not provision the Node ${nodeVersion} binary`);
			expect(result.stderr).toContain(`${host}: Failed to extract Node.js archive with \`tar\``);
			expect(result.stderr).toContain(missingTool);
			expect(readFileSync(join(stageDir, "kept.txt"), "utf8")).toBe("kept\n");
			expect(readFileSync(join(stageDir, "manifest.json"), "utf8")).toBe(manifest);
			rmSync(join(stageDir, "kept.txt"));
		}, 180_000);

		it("gives Crust builds that provision one target at once the whole Node binary", async () => {
			// A cold tsdown cache; the second build starts while the first unpacks the host target's Node.
			const cache = mkdtempSync(join(root, "tsdown-cache-"));
			const env = { XDG_CACHE_HOME: cache, LOCALAPPDATA: cache, HOME: cache };
			const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
			Object.assign(process.env, env);
			let compiler: Awaited<ReturnType<typeof resolveNodeBinaryCompiler>>;
			let cachedNode: string;
			try {
				// The runner keeps this environment, so both provisionings use the cold cache.
				compiler = await withPathPrefix(requireSeaNodeBinDir(), () =>
					resolveNodeBinaryCompiler(packageJson, project),
				);
				cachedNode = getCachedBinaryPath(nodeExeTarget(hostNodeTarget(), nodeVersion));
			} finally {
				for (const [key, value] of Object.entries(saved)) {
					if (value === undefined) {
						delete process.env[key];
					} else {
						process.env[key] = value;
					}
				}
			}
			// A lock a killed build left behind is taken over, not waited for.
			mkdirSync(dirname(cachedNode), { recursive: true });
			const deadPid = spawnSync(process.execPath, ["-e", ""], { timeout: 10_000 }).pid;
			writeFileSync(`${cachedNode}.crust-lock`, JSON.stringify({ pid: deadPid, host: hostname() }));
			const first = provisionNodeExeTargets([hostNodeTarget()], project, compiler);
			// A failed first provisioning ends the wait with its error.
			while (!existsSync(cachedNode)) {
				await Promise.race([sleep(10), first]);
			}
			const second = await provisionNodeExeTargets([hostNodeTarget()], project, compiler);
			const sizeWhenSecondReturned = statSync(cachedNode).size;
			expect(second).toEqual(await first);
			expect(sizeWhenSecondReturned).toBe(statSync(cachedNode).size);
		}, 180_000);

		it("requires Bun, which bundles every command, before staging even without validation", async () => {
			const manifest = readFileSync(join(stageDir, "manifest.json"), "utf8");
			const path = process.env.PATH;
			// The host target's Node is cached by now, so only Bun is missing.
			process.env.PATH = requireSeaNodeBinDir();
			const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
			let result: Awaited<ReturnType<typeof crustBuild>>;
			try {
				result = await captureExecute(defineCommand("test").add(buildCommand), [
					"build",
					"--no-validate",
					"--no-typecheck",
				]);
			} finally {
				cwd.mockRestore();
				process.env.PATH = path;
			}
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain("bun was not found on PATH.");
			expect(readFileSync(join(stageDir, "manifest.json"), "utf8")).toBe(manifest);
		}, 120_000);

		// Last, because its setup moves the project's node_modules away from the builds above.
		describe.skipIf(consumerNode === null)("installed from its tarballs", () => {
			beforeAll(async () => {
				const alias = NODE_TARGETS.info[hostNodeTarget()].alias;
				writeFile(
					join(consumer, "package.json"),
					JSON.stringify({
						name: "consumer",
						private: true,
						dependencies: {
							"@scope/node-exe": rootTarball,
							[`@scope/node-exe-${alias}`]: platformTarball,
						},
					}),
				);
				// The consumer's npm and Node, not the builder's: no package demands the embedded version.
				const install = await runBoundedProcess(
					requireTool("npm"),
					["install", "--engine-strict", "--no-audit", "--no-fund"],
					{ cwd: consumer, timeout: 60_000 },
				);
				if (install.exitCode !== 0) {
					throw new Error(install.stderr);
				}
				// Nothing may resolve from the build machine any more.
				renameSync(join(project, "node_modules"), join(project, "node_modules.moved"));
			}, 90_000);

			it("installs with strict engines and runs each command without Node or the project", async () => {
				const alias = NODE_TARGETS.info[hostNodeTarget()].alias;
				const platformDir = join(consumer, "node_modules", "@scope", `node-exe-${alias}`);
				const greetBinary = join(platformDir, "bin", `greet-${host}${exe}`);
				const expected = {
					greeting: "HELLO ADA!",
					node: `v${nodeVersion}`,
					bun: null,
					sea: true,
					origin: "https://later.example",
					region: "environment",
					// A --define constant, through the Bun bundle and tsdown's rebundle.
					release: "1.2.3",
					secret: null,
					helper: "imported",
					cjs: ["string", process.platform === "win32" ? "\\" : "/"],
					dynamicImport: process.platform === "win32" ? "\\" : "/",
					asset: "hello from assets",
					man: ".Dd",
				};
				const direct = await runWithoutNode(greetBinary, ["ada", "--shout"]);
				expect(direct.exitCode, direct.stderr).toBe(0);
				expect(direct.stderr.trim()).toBe("to stderr");
				expect(JSON.parse(direct.stdout)).toEqual(expected);
				// Only a builder Node that is the exact embedded binary, without
				// NODE_OPTIONS, writes a code cache V8 accepts; any other gets none
				// rather than a rejected one. Ask the Node for its execPath, as the
				// build does: on PATH it may be a version-manager shim.
				const builderNode = spawnSync(
					join(requireSeaNodeBinDir(), `node${exe}`),
					["-p", "process.execPath"],
					{
						encoding: "utf8",
						timeout: 10_000,
					},
				).stdout.trim();
				const embedsBuilder =
					!process.env.NODE_OPTIONS &&
					readFileSync(getCachedBinaryPath(nodeExeTarget(hostNodeTarget(), nodeVersion))).equals(
						readFileSync(builderNode),
					);
				const traced = await runWithoutNode(greetBinary, ["ada"], { NODE_DEBUG_NATIVE: "SEA" });
				expect(traced.exitCode, traced.stderr).toBe(0);
				expect(traced.stderr).not.toContain("rejected");
				expect(traced.stderr.includes("SEA module code cache accepted")).toBe(embedsBuilder);
				expect(hostBuild.stdout).toContain(
					embedsBuilder ? "· code cache on" : "· code cache off (",
				);

				const help = await runWithoutNode(greetBinary, ["--help"]);
				expect(help.exitCode, help.stderr).toBe(0);
				expect(help.stdout).toContain("Greets from a Node binary");
				const invalid = await runWithoutNode(greetBinary, []);
				expect(invalid.exitCode).toBe(2);
				expect(invalid.stderr).toContain('Missing required argument "<name>"');
				const admin = await runWithoutNode(join(platformDir, "bin", `admin-${host}${exe}`), []);
				expect(admin.stdout.trim()).toBe("admin ran");
				expect(admin.exitCode).toBe(3);

				// Build-only protocol variables cannot turn the finished binary into a snapshot run.
				const snapshotPath = join(root, "snapshot.json");
				const protocol = await runWithoutNode(greetBinary, ["ada"], {
					CRUST_INTERNAL_SNAPSHOT_PATH: snapshotPath,
					CRUST_INTERNAL_BUILD_OUT_DIR: join(root, "hooks"),
				});
				expect(protocol.exitCode, protocol.stderr).toBe(0);
				expect(JSON.parse(protocol.stdout)).toMatchObject({
					greeting: "hello ada!",
					asset: "hello from assets",
				});
				expect(existsSync(snapshotPath)).toBe(false);
				expect(existsSync(join(root, "hooks"))).toBe(false);

				// The npm launcher runs on the consumer's Node and hands off to the embedded one.
				const launched = await runBoundedProcess(
					requireTool("node"),
					[launcher, "ada", "--shout"],
					{
						cwd: elsewhere,
						timeout: 20_000,
					},
				);
				expect(launched.exitCode, launched.stderr).toBe(0);
				expect(JSON.parse(launched.stdout)).toEqual(expected);
			}, 120_000);

			// Windows starts no file by its shebang.
			it.skipIf(process.platform === "win32")(
				"leaves the npm launcher needing a Node on PATH",
				async () => {
					const withoutNode = await runWithoutNode(realpathSync(launcher), ["ada"]);
					expect(withoutNode.exitCode).not.toBe(0);
					expect(withoutNode.stdout).not.toContain("hello");
				},
				30_000,
			);
		});
	},
);
