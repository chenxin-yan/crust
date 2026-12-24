import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import crustPackage from "../../package.json" with { type: "json" };
import { resolveNodeBuildRunner } from "../../src/compilers.ts";
import type { BuildCompiler } from "../../src/compilers.ts";
import {
	assertNodeExeBackendSupports,
	formatCodeCache,
	nodeExeTarget,
	provisionNodeExeTargets,
	resolveNodeExeBackend,
} from "../../src/node-exe.ts";
import { NODE_TARGETS } from "../../src/targets.ts";

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("nodeExeTarget", () => {
	it("maps each target to tsdown's executable target and npm metadata", () => {
		expect(
			NODE_TARGETS.targets.map((target) => [
				target,
				nodeExeTarget(target, "26.10.0"),
				NODE_TARGETS.info[target].platformKey,
			]),
		).toEqual([
			["linux-x64", { platform: "linux", arch: "x64", nodeVersion: "26.10.0" }, "linux-x64"],
			["linux-arm64", { platform: "linux", arch: "arm64", nodeVersion: "26.10.0" }, "linux-arm64"],
			["darwin-x64", { platform: "darwin", arch: "x64", nodeVersion: "26.10.0" }, "darwin-x64"],
			[
				"darwin-arm64",
				{ platform: "darwin", arch: "arm64", nodeVersion: "26.10.0" },
				"darwin-arm64",
			],
			["win-x64", { platform: "win", arch: "x64", nodeVersion: "26.10.0" }, "win32-x64"],
			["win-arm64", { platform: "win", arch: "arm64", nodeVersion: "26.10.0" }, "win32-arm64"],
		]);
		// Official Node Linux builds link glibc; npm must skip them on musl.
		expect(NODE_TARGETS.info["linux-arm64"].libc).toBe("glibc");
	});
});

describe("formatCodeCache", () => {
	it("says on, or off with the reason, and groups targets only when they differ", () => {
		expect(formatCodeCache({ "linux-x64": true })).toBe("on");
		expect(
			formatCodeCache({
				"linux-x64": "NODE_OPTIONS is set",
				"darwin-arm64": "NODE_OPTIONS is set",
			}),
		).toBe("off (NODE_OPTIONS is set)");
		expect(
			formatCodeCache({
				"linux-x64": true,
				"darwin-arm64": "cross-built",
				"win-x64": "cross-built",
			}),
		).toBe("on for linux-x64; off for darwin-arm64, win-x64 (cross-built)");
	});
});

const nodeCompiler = (version: string): BuildCompiler => ({
	runtime: "node",
	runner: { command: "/opt/node/bin/node", env: {} },
	version,
});

describe("Node binary compiler", () => {
	const nodePath = which("node");
	const pins = crustPackage.devDependencies;
	const backend = { version: "0.23.10", engines: "^22.18.0 || ^24.11.0 || >=26.0.0" };
	// A loadable stand-in for a tsdown or @tsdown/exe package at `version`.
	const fakePackage = async (at: string, name: string, version: string) => {
		await mkdir(at, { recursive: true });
		await writeFile(
			join(at, "package.json"),
			JSON.stringify({
				name,
				version,
				type: "module",
				engines: { node: backend.engines },
				exports: { "./package.json": "./package.json", "./internal": "./internal.js" },
			}),
		);
		await writeFile(join(at, "internal.js"), 'export const NODE_SEA_MIN_VERSION = "25.7.0";\n');
	};

	describe.skipIf(nodePath === null)("Node binary cache", () => {
		let project: string;
		let cached: string;
		const dead = JSON.stringify({ pid: 2 ** 31 - 2, host: hostname() });
		const provision = () =>
			provisionNodeExeTargets(["linux-x64"], project, {
				runtime: "node",
				version: "26.10.0",
				runner: resolveNodeBuildRunner(),
				backend: {
					...backend,
					seaMinVersion: "25.7.0",
					packageJsonPath: join(project, "node_modules", "tsdown", "package.json"),
				},
			});

		beforeEach(async () => {
			project = await mkdtemp(join(tmpdir(), "crust-cache-"));
			cached = join(project, "node");
			const modules = join(project, "node_modules");
			const tsdown = join(modules, "tsdown");
			const exe = join(modules, "@tsdown", "exe");
			await fakePackage(tsdown, "tsdown", pins.tsdown);
			await mkdir(exe, { recursive: true });
			await writeFile(
				join(exe, "index.js"),
				`
const fs = require("node:fs");
const path = ${JSON.stringify(cached)};
exports.getCachedBinaryPath = () => path;
exports.resolveNodeBinary = async () => {
	if (fs.existsSync(path)) return;
	if (fs.existsSync(path + ".fail")) {
		fs.mkdirSync(path);
		throw new Error("extraction failed");
	}
	fs.writeFileSync(path + ".started", "", { flag: "wx" });
	await new Promise(resolve => setTimeout(resolve, 100));
	fs.writeFileSync(path, "complete");
};`,
			);
		});

		afterEach(async () => {
			await rm(project, { recursive: true, force: true });
		});

		it("recovers an interrupted extraction once across concurrent builds", async () => {
			await writeFile(cached, "partial");
			await writeFile(`${cached}.crust-lock`, dead);
			await Promise.all([provision(), provision()]);
			expect(await readFile(cached, "utf8")).toBe("complete");
		});

		it("identifies a dead recoverer without deleting its lock", async () => {
			const recovery = `${cached}.crust-lock.recover`;
			await writeFile(`${cached}.crust-lock`, dead);
			await writeFile(recovery, dead);
			await expect(provision()).rejects.toThrow(
				`Stop all builds sharing this cache before removing ${recovery}`,
			);
			expect(await readFile(recovery, "utf8")).toBe(dead);
		});

		it("does not trust a partial binary when extraction and cleanup both fail", async () => {
			await writeFile(`${cached}.fail`, "");
			await expect(provision()).rejects.toThrow("extraction failed");
			await rm(`${cached}.fail`);
			await rm(cached, { recursive: true });
			await writeFile(cached, "partial");
			await provision();
			expect(await readFile(cached, "utf8")).toBe("complete");
		});
	});

	it("tells tsdown's package engines apart from its executable minimum", () => {
		expect(() =>
			assertNodeExeBackendSupports(nodeCompiler("25.9.0"), { ...backend, seaMinVersion: "25.7.0" }),
		).toThrow(
			'Node 25.9.0 (/opt/node/bin/node) is not supported by tsdown 0.23.10, which builds node standalone binaries: its package requires Node "^22.18.0 || ^24.11.0 || >=26.0.0".\n' +
				"  Binaries embed the selected node's version; crust does not install or upgrade it.\n" +
				"  Put a supported node first on PATH (e.g. with your version manager).",
		);
		expect(() =>
			assertNodeExeBackendSupports(nodeCompiler("24.21.0"), {
				...backend,
				seaMinVersion: "25.7.0",
			}),
		).toThrow(
			"Node 24.21.0 (/opt/node/bin/node) cannot build standalone executables: tsdown 0.23.10's executable builder requires Node 25.7.0 or later.",
		);
		expect(() => assertNodeExeBackendSupports(nodeCompiler("24.21.0"), backend)).not.toThrow();
		expect(() =>
			assertNodeExeBackendSupports(nodeCompiler("26.10.0"), {
				...backend,
				seaMinVersion: "25.7.0",
			}),
		).not.toThrow();
	});

	it.skipIf(nodePath === null)(
		"reads both requirements from the project's tsdown, under the selected node",
		async () => {
			// This package is such a project: it installs the backend it pins.
			const project = resolve(import.meta.dirname, "../..");
			const compiler = { ...nodeCompiler("24.21.0"), runner: resolveNodeBuildRunner() };
			await expect(resolveNodeExeBackend(compiler, project)).rejects.toThrow(
				`Node 24.21.0 (${nodePath}) cannot build standalone executables: tsdown 0.23.10's executable builder requires Node 25.7.0 or later.`,
			);
			await expect(
				resolveNodeExeBackend({ ...compiler, version: "25.9.0" }, project),
			).rejects.toThrow('its package requires Node "^22.18.0 || ^24.11.0 || >=26.0.0"');
			const backendInstalled = await resolveNodeExeBackend(
				{ ...compiler, version: "26.10.0" },
				project,
			);
			expect(backendInstalled).toMatchObject({ ...backend, seaMinVersion: "25.7.0" });
			expect(await realpath(backendInstalled.packageJsonPath)).toBe(
				await realpath(fileURLToPath(import.meta.resolve("tsdown/package.json"))),
			);
		},
	);

	it("never resolves the backend from outside the project, even through NODE_PATH", async () => {
		const project = await mkdtemp(join(tmpdir(), "crust-no-backend-"));
		// Where the repository's tsdown really lives; Node's require would fall back to it.
		vi.stubEnv(
			"NODE_PATH",
			resolve(fileURLToPath(import.meta.resolve("tsdown/package.json")), "..", ".."),
		);
		try {
			await expect(resolveNodeExeBackend(nodeCompiler("26.10.0"), project)).rejects.toThrow(
				`tsdown, which builds node standalone binaries, is not installed in ${project}.\n  crust builds node standalone binaries with the project's own tsdown and @tsdown/exe, at the exact versions it is tested with.\n  Install both as devDependencies: tsdown@${pins.tsdown} @tsdown/exe@${pins["@tsdown/exe"]}.`,
			);
		} finally {
			await rm(project, { recursive: true, force: true });
		}
	});

	it.skipIf(nodePath === null)(
		"uses only the pinned backend, found from the project, across npm and pnpm layouts",
		async () => {
			const dir = await realpath(await mkdtemp(join(tmpdir(), "crust-backend-layouts-")));
			const compiler = { ...nodeCompiler("26.10.0"), runner: resolveNodeBuildRunner() };
			const resolveFrom = (project: string) => resolveNodeExeBackend(compiler, project);
			try {
				// npm: both packages belong in the project's node_modules, at the versions crust pins.
				const npm = join(dir, "npm");
				const npmModules = join(npm, "node_modules");
				await fakePackage(join(npmModules, "tsdown"), "tsdown", "0.22.0");
				await expect(resolveFrom(npm)).rejects.toThrow(
					`@tsdown/exe is not installed beside tsdown (${join(npmModules, "tsdown", "package.json")}).`,
				);
				await fakePackage(join(npmModules, "@tsdown", "exe"), "@tsdown/exe", "0.22.0");
				await expect(resolveFrom(npm)).rejects.toThrow(
					`tsdown 0.22.0 (${join(npmModules, "tsdown", "package.json")}) is not the tsdown ${pins.tsdown} that crust builds node standalone binaries with.\n  crust builds node standalone binaries with the project's own tsdown and @tsdown/exe`,
				);
				await fakePackage(join(npmModules, "tsdown"), "tsdown", pins.tsdown);
				await expect(resolveFrom(npm)).rejects.toThrow(
					`@tsdown/exe 0.22.0 (${join(npmModules, "@tsdown", "exe", "package.json")}) is not the @tsdown/exe ${pins["@tsdown/exe"]} that crust builds node standalone binaries with.`,
				);
				await fakePackage(join(npmModules, "@tsdown", "exe"), "@tsdown/exe", pins["@tsdown/exe"]);
				// A workspace package finds the backend its workspace root hoists.
				const workspacePackage = join(npm, "packages", "cli");
				await mkdir(workspacePackage, { recursive: true });
				await expect(resolveFrom(workspacePackage)).resolves.toMatchObject({
					packageJsonPath: join(npmModules, "tsdown", "package.json"),
					version: pins.tsdown,
				});

				// pnpm: the project's tsdown is a symlink into the store, where @tsdown/exe sits beside
				// tsdown's real directory; another version hoisted into .pnpm/node_modules never wins.
				const pnpm = join(dir, "pnpm");
				const store = join(pnpm, "node_modules", ".pnpm");
				const tsdownModules = join(store, `tsdown@${pins.tsdown}`, "node_modules");
				await fakePackage(join(tsdownModules, "tsdown"), "tsdown", pins.tsdown);
				await fakePackage(join(store, "node_modules", "@tsdown", "exe"), "@tsdown/exe", "0.22.0");
				await symlink(
					join(tsdownModules, "tsdown"),
					join(pnpm, "node_modules", "tsdown"),
					"junction",
				);
				await expect(resolveFrom(pnpm)).rejects.toThrow("is not the @tsdown/exe");
				await fakePackage(
					join(tsdownModules, "@tsdown", "exe"),
					"@tsdown/exe",
					pins["@tsdown/exe"],
				);
				await expect(resolveFrom(pnpm)).resolves.toMatchObject({
					packageJsonPath: join(pnpm, "node_modules", "tsdown", "package.json"),
					version: pins.tsdown,
				});
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		},
	);
});
