import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type { JsonValue } from "@crustjs/utils/json";
import type { BuildReport } from "crustjs";
import { afterAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { readJsonObject } from "../tests/helpers.ts";
import { runDistributeBuild, validatePackageIdentity } from "./distribute.ts";
import type { DistributeBuildPlan, Distribution, IdentifiedPackageJson } from "./distribute.ts";
import { readPublishManifest } from "./publish.ts";
import { BUN_TARGETS, NODE_TARGETS } from "./targets.ts";
import type { BunTarget, NodeTarget } from "./targets.ts";

const io = { stdout: () => {}, stderr: () => {} };

function createPlan(
	cwd: string,
	packageJson: IdentifiedPackageJson,
	overrides: Partial<DistributeBuildPlan> = {},
): DistributeBuildPlan {
	return {
		cwd,
		entries: [{ command: "test-cli", entryPath: join(cwd, "src", "cli.ts") }],
		stageDir: join(cwd, ".crust"),
		runtime: "bun",
		validate: false,
		outDir: join(cwd, ".crust", "artifacts"),
		userPackageJson: packageJson,
		include: [],
		external: [],
		...overrides,
	};
}

const fakeExecutor = async (_entryPath: string, outfilePath: string) => {
	writeFileSync(outfilePath, "fake binary\n");
};

function bunDistribution(
	targets: Array<BunTarget> = ["bun-darwin-arm64"],
	execute: (
		entryPath: string,
		outfilePath: string,
		target: BunTarget,
	) => Promise<void> = fakeExecutor,
): Distribution<BunTarget> {
	return { table: BUN_TARGETS, targets, embeddedRuntimeVersion: "1.4.2", execute };
}

const rootOnlyDistribution: Distribution<never> = { execute: fakeExecutor };

const failAdminLinux = async (entryPath: string, outfilePath: string, target: BunTarget) => {
	if (target === "bun-linux-x64" && entryPath.endsWith("admin.ts")) {
		throw new Error("compile failed");
	}
	await fakeExecutor(entryPath, outfilePath);
};

describe("runDistributeBuild", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-distribute-"));

	beforeEach(() => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		writeFileSync(join(tmpDir, "src", "cli.ts"), "export {};\n");
		writeFileSync(join(tmpDir, "LICENSE"), "test license\n");
	});

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	const run = (...args: Array<string>) =>
		spawnSync(
			process.execPath,
			[join(import.meta.dirname, "../.crust/root/bin/crust.js"), ...args],
			{
				cwd: tmpDir,
				env: { ...process.env, PATH: "" },
				encoding: "utf8",
				timeout: 15_000,
			},
		);

	it("assembles Node stages in release order without reapplying compiler options", async () => {
		const targets: Array<NodeTarget> = ["win-x64", "linux-x64"];
		const project = {
			name: "test-cli",
			version: "1.0.0",
			// Runners can override compiler defaults with --no-trim. Assembly has no such flag.
			crust: { runtime: "node", artifact: "binary", targets, trim: true },
		};
		writeFileSync(join(tmpDir, "package.json"), JSON.stringify(project));
		for (const target of targets) {
			await runDistributeBuild(
				createPlan(tmpDir, project, { runtime: "node", stageDir: join(tmpDir, target) }),
				{
					table: NODE_TARGETS,
					targets: [target],
					embeddedRuntimeVersion: "26.10.0",
					execute: fakeExecutor,
				},
				io,
			);
		}
		const combined = run("combine", ...targets.toReversed());
		expect(combined.status, combined.stderr).toBe(0);
		const stage = join(tmpDir, ".crust");
		expect(readPublishManifest(stage)).toMatchObject({
			runtime: "node",
			embeddedRuntimeVersion: "26.10.0",
			publishOrder: ["windows-x64", "linux-x64", "root"],
		});
		const launcher = readFileSync(join(stage, "root/bin/test-cli.js"), "utf8");
		expect(launcher).toContain("test-cli-win-x64.exe");
		expect(launcher).toContain("test-cli-linux-x64");
		const preview = run("publish", "--dry-run");
		expect(preview.status, preview.stderr).toBe(0);
	}, 30_000);

	it("combines runner stages into one publishable release without replacing it on errors", async () => {
		const targets: Array<BunTarget> = ["bun-linux-x64", "bun-darwin-arm64"];
		const project = {
			name: "@scope/test-cli",
			version: "1.0.0",
			crust: { artifact: "binary", aot: true, targets, include: ["data"] },
		};
		writeFileSync(join(tmpDir, "package.json"), JSON.stringify(project));
		mkdirSync(join(tmpDir, "data"));
		writeFileSync(join(tmpDir, "data/payload"), "shared");
		for (const target of targets) {
			const stageDir = join(tmpDir, target);
			const outDir = join(stageDir, "artifacts");
			mkdirSync(join(outDir, "man"), { recursive: true });
			writeFileSync(join(outDir, "man/test-cli.1"), "manual");
			writeFileSync(join(outDir, "summary.txt"), "success");
			await runDistributeBuild(
				createPlan(tmpDir, project, {
					stageDir,
					outDir,
					validate: true,
					include: project.crust.include,
				}),
				bunDistribution([target]),
				io,
			);
		}
		const combine = (...dirs: Array<string>) => run("combine", ...dirs);
		const result = combine(...targets.toReversed());
		expect(result.status, result.stderr).toBe(0);
		const stage = join(tmpDir, ".crust");
		const manifest = readPublishManifest(stage);
		expect(manifest.publishOrder).toEqual(["linux-x64", "darwin-arm64", "root"]);
		const launcher = readFileSync(join(stage, "root/bin/test-cli.js"), "utf8");
		for (const target of targets) {
			expect(launcher).toContain(`test-cli-${target}`);
		}
		const dryRun = run("publish", "--dry-run");
		expect(dryRun.status, dryRun.stderr).toBe(0);
		expect(combine(...targets, ...targets).stderr).toMatch(/duplicate/i);
		expect(combine("bun-linux-x64").stderr).toMatch(/incomplete/i);
		const platform = join(tmpDir, "bun-linux-x64/linux-x64");
		const payload = join(platform, "bin/data/payload");
		rmSync(payload);
		expect.soft(combine(...targets).stderr).toContain(join("data", "payload"));
		writeFileSync(payload, "shared");
		const manual = join(platform, "bin/man/test-cli.1");
		writeFileSync(manual, "changed");
		expect.soft(combine(...targets).stderr).toContain(join("man", "test-cli.1"));
		writeFileSync(manual, "manual");
		const metadata = join(platform, "package.json");
		const original = readJsonObject(metadata);
		writeFileSync(
			metadata,
			JSON.stringify({ ...original, publishConfig: { registry: "https://other.invalid/" } }),
		);
		expect.soft(combine(...targets).stderr).toContain("publishConfig");
		writeFileSync(metadata, JSON.stringify(original));
		const report = join(tmpDir, "bun-linux-x64/artifacts/summary.txt");
		writeFileSync(report, "different");
		expect.soft(combine(...targets).stderr).toContain("summary.txt");
		writeFileSync(report, "success");
		const shared = join(tmpDir, "bun-linux-x64/root/README.md");
		writeFileSync(shared, "different release");
		expect(combine(...targets).stderr).toContain("shared files");
		rmSync(shared);
		symlinkSync(join(tmpDir, "src"), shared, "junction");
		expect(combine(...targets).stderr).toContain("regular file");
		rmSync(shared);
		const path = join(tmpDir, "bun-linux-x64/manifest.json");
		writeFileSync(
			path,
			JSON.stringify({ ...readJsonObject(path), embeddedRuntimeVersion: "1.5.1" }),
		);
		expect(combine(...targets).stderr).toMatch(/runtime version/i);
		expect(readPublishManifest(stage)).toEqual(manifest);
	}, 30_000);

	it("stages manifests, package metadata, resolver, licenses, and fake binary outputs", async () => {
		const packageJson = {
			$schema: "./node_modules/@crustjs/cli/schema/package.json",
			name: "@scope/test-package-cli",
			version: "0.1.0",
			description: "CLI tooling",
			crust: { runtime: "bun" },
			bin: { "test-cli": "src/cli.ts" },
			// pnpm promotes `publishConfig.bin` into the packed manifest; the staged `bin` is generated.
			publishConfig: { access: "public", bin: { "test-cli": "dist/cli.js" } },
		};
		const plan = createPlan(tmpDir, packageJson);
		const outputs: Array<string> = [];

		await runDistributeBuild(
			plan,
			bunDistribution(
				["bun-linux-x64", "bun-linux-x64-musl", "bun-windows-arm64"],
				async (entryPath: string, outfilePath: string) => {
					outputs.push(outfilePath);
					await fakeExecutor(entryPath, outfilePath);
				},
			),
			io,
		);

		const manifest = readJsonObject(join(plan.stageDir, "manifest.json"));
		expect(manifest).toMatchObject({
			runtime: "bun",
			artifact: "binary",
			embeddedRuntimeVersion: "1.4.2",
		});
		expect(manifest.root).toEqual({
			name: "@scope/test-package-cli",
			dir: "root",
			bins: ["test-cli"],
		});
		// Binaries are named after the command, not the package.
		expect(manifest.packages).toEqual([
			expect.objectContaining({
				target: "linux-x64",
				name: "@scope/test-package-cli-linux-x64",
				bins: { "test-cli": "bin/test-cli-bun-linux-x64" },
			}),
			expect.objectContaining({
				target: "linux-x64-musl",
				name: "@scope/test-package-cli-linux-x64-musl",
				bins: { "test-cli": "bin/test-cli-bun-linux-x64-musl" },
			}),
			expect.objectContaining({
				target: "windows-arm64",
				name: "@scope/test-package-cli-windows-arm64",
				bins: { "test-cli": "bin/test-cli-bun-windows-arm64.exe" },
			}),
		]);
		expect(manifest.publishOrder).toEqual(["linux-x64", "linux-x64-musl", "windows-arm64", "root"]);

		// glibc and musl packages share os/cpu; `libc` is what lets npm skip the wrong one.
		const platformPackage = (dir: string) =>
			readJsonObject(join(plan.stageDir, dir, "package.json"));
		expect(platformPackage("linux-x64")).toMatchObject({
			os: ["linux"],
			cpu: ["x64"],
			libc: ["glibc"],
		});
		// The root package provides the command: a platform package is not installed on its own.
		expect(platformPackage("linux-x64")).not.toHaveProperty("bin");
		expect(platformPackage("linux-x64-musl")).toMatchObject({
			os: ["linux"],
			cpu: ["x64"],
			libc: ["musl"],
		});
		expect(platformPackage("windows-arm64")).not.toHaveProperty("libc");
		// npm reads publishConfig.access from each staged package.json.
		expect(platformPackage("linux-x64").publishConfig).toEqual({ access: "public" });
		// Editor-only `$schema` (create-crust templates set it) and the `crust` build
		// config are project-side; neither belongs in a published package.
		expect(platformPackage("linux-x64")).not.toHaveProperty("$schema");
		expect(platformPackage("linux-x64")).not.toHaveProperty("crust");

		const rootPackage = readJsonObject(join(plan.stageDir, "root", "package.json"));
		expect(rootPackage.publishConfig).toEqual({ access: "public" });
		expect(rootPackage).not.toHaveProperty("$schema");
		expect(rootPackage).not.toHaveProperty("crust");
		expect(rootPackage.bin).toEqual({ "test-cli": "bin/test-cli.js" });
		expect(rootPackage.optionalDependencies).toEqual({
			"@scope/test-package-cli-linux-x64": "0.1.0",
			"@scope/test-package-cli-linux-x64-musl": "0.1.0",
			"@scope/test-package-cli-windows-arm64": "0.1.0",
		});
		const resolver = readFileSync(join(plan.stageDir, "root", "bin", "test-cli.js"), "utf8");
		expect(resolver).toContain('const NAME = "test-cli";');
		// The version optionalDependencies pins, which the launcher requires of a platform package.
		expect(resolver).toContain('const VERSION = "0.1.0";');
		expect(resolver).toContain('"packagePathSegment": "test-package-cli-linux-x64"');
		expect(resolver).toContain('"binaryFilename": "test-cli-bun-linux-x64"');
		expect(resolver).toContain("Unsupported platform:");
		expect(resolver).toContain('"linux-x64-musl": {');
		expect(resolver).toContain("Supported platforms: linux-x64, linux-x64-musl, windows-arm64");
		expect(resolver).toContain("Missing platform package");
		expect(resolver).toContain("optional dependencies are enabled");
		expect(readFileSync(join(plan.stageDir, "root", "LICENSE"), "utf8")).toBe("test license\n");
		expect(outputs).toEqual([
			join(plan.stageDir, "linux-x64", "bin", "test-cli-bun-linux-x64"),
			join(plan.stageDir, "linux-x64-musl", "bin", "test-cli-bun-linux-x64-musl"),
			join(plan.stageDir, "windows-arm64", "bin", "test-cli-bun-windows-arm64.exe"),
		]);
	});

	it("stages one launcher and one binary per command in every package", async () => {
		writeFileSync(join(tmpDir, "src", "admin.ts"), "export {};\n");
		const plan = createPlan(
			tmpDir,
			{ name: "@scope/suite", version: "1.0.0" },
			{
				entries: [
					{ command: "greet", entryPath: join(tmpDir, "src", "cli.ts") },
					{ command: "admin", entryPath: join(tmpDir, "src", "admin.ts") },
				],
			},
		);
		const calls: Array<[string, string, BunTarget]> = [];

		await runDistributeBuild(
			plan,
			bunDistribution(
				["bun-linux-x64", "bun-windows-x64"],
				async (entryPath, outfilePath, target) => {
					calls.push([entryPath, outfilePath, target]);
					await fakeExecutor(entryPath, outfilePath);
				},
			),
			io,
		);

		// Each entry compiles from its own source, grouped by target.
		expect(calls).toEqual([
			[
				join(tmpDir, "src", "cli.ts"),
				join(plan.stageDir, "linux-x64", "bin", "greet-bun-linux-x64"),
				"bun-linux-x64",
			],
			[
				join(tmpDir, "src", "admin.ts"),
				join(plan.stageDir, "linux-x64", "bin", "admin-bun-linux-x64"),
				"bun-linux-x64",
			],
			[
				join(tmpDir, "src", "cli.ts"),
				join(plan.stageDir, "windows-x64", "bin", "greet-bun-windows-x64.exe"),
				"bun-windows-x64",
			],
			[
				join(tmpDir, "src", "admin.ts"),
				join(plan.stageDir, "windows-x64", "bin", "admin-bun-windows-x64.exe"),
				"bun-windows-x64",
			],
		]);
		expect(readJsonObject(join(plan.stageDir, "root", "package.json"))).toMatchObject({
			bin: { greet: "bin/greet.js", admin: "bin/admin.js" },
			// One platform package per target, never per command.
			optionalDependencies: {
				"@scope/suite-linux-x64": "1.0.0",
				"@scope/suite-windows-x64": "1.0.0",
			},
		});
		expect(
			readPublishManifest(plan.stageDir).packages.find((pkg) => pkg.dir === "windows-x64")?.bins,
		).toEqual({ greet: "bin/greet-bun-windows-x64.exe", admin: "bin/admin-bun-windows-x64.exe" });
		expect(readFileSync(join(plan.stageDir, "root", "bin", "admin.js"), "utf8")).toContain(
			'"binaryFilename": "admin-bun-linux-x64"',
		);
		expect(readJsonObject(join(plan.stageDir, "manifest.json"))).toMatchObject({
			root: { bins: ["greet", "admin"] },
			packages: [
				expect.objectContaining({
					dir: "linux-x64",
					bins: { greet: "bin/greet-bun-linux-x64", admin: "bin/admin-bun-linux-x64" },
				}),
				expect.objectContaining({
					dir: "windows-x64",
					bins: { greet: "bin/greet-bun-windows-x64.exe", admin: "bin/admin-bun-windows-x64.exe" },
				}),
			],
		});

		// Root-only packages get one bundle per command.
		const nodePlan = { ...plan, stageDir: join(tmpDir, ".node-stage") };
		await runDistributeBuild(nodePlan, rootOnlyDistribution, io);
		expect(readFileSync(join(nodePlan.stageDir, "root", "bin", "greet.js"), "utf8")).toBe(
			"fake binary\n",
		);
		expect(readFileSync(join(nodePlan.stageDir, "root", "bin", "admin.js"), "utf8")).toBe(
			"fake binary\n",
		);
		const rootOnlyManifest = readJsonObject(join(nodePlan.stageDir, "manifest.json"));
		expect(rootOnlyManifest).toMatchObject({
			runtime: "bun",
			artifact: "package",
			root: { bins: ["greet", "admin"], beside: [] },
			packages: [],
		});
		// A runtime package embeds no runtime, so no compiler version is recorded as one.
		expect(rootOnlyManifest).not.toHaveProperty("embeddedRuntimeVersion");

		// The files a launcher runs from are recorded, for `crust publish` to check.
		const launcherPlan = { ...plan, stageDir: join(tmpDir, ".launcher-stage") };
		await runDistributeBuild(
			launcherPlan,
			{
				execute: async (entryPath, outfilePath) => {
					await fakeExecutor(entryPath, outfilePath);
					if (!outfilePath.endsWith("greet.js")) {
						return undefined;
					}
					writeFileSync(join(outfilePath, "..", "_greet.js"), "bundle\n");
					return { said: "code cache on", beside: ["_greet.js"] };
				},
			},
			io,
		);
		expect(readJsonObject(join(launcherPlan.stageDir, "manifest.json"))).toMatchObject({
			root: { bins: ["greet", "admin"], beside: ["_greet.js"] },
		});
	});

	it("stages a root-only package whose bin is the executor output", async () => {
		const plan = createPlan(
			tmpDir,
			{
				name: "@scope/node-cli",
				version: "0.3.0",
				dependencies: { crustjs: "^1.0.0" },
				bin: { "node-cli": "src/cli.ts" },
			},
			{ entries: [{ command: "node-cli", entryPath: join(tmpDir, "src", "cli.ts") }] },
		);
		const outputs: Array<string> = [];

		await runDistributeBuild(
			plan,
			{
				execute: async (entryPath: string, outfilePath: string) => {
					outputs.push(outfilePath);
					await fakeExecutor(entryPath, outfilePath);
				},
			},
			io,
		);

		const rootBin = join(plan.stageDir, "root", "bin", "node-cli.js");
		expect(outputs).toEqual([rootBin]);
		expect(readFileSync(rootBin, "utf8")).toBe("fake binary\n");
		const rootPackage = readJsonObject(join(plan.stageDir, "root", "package.json"));
		expect(rootPackage).toMatchObject({
			name: "@scope/node-cli",
			version: "0.3.0",
			type: "module",
			files: ["bin"],
			bin: { "node-cli": "bin/node-cli.js" },
		});
		expect(rootPackage).not.toHaveProperty("optionalDependencies");
		expect(rootPackage).not.toHaveProperty("dependencies");
		expect(readJsonObject(join(plan.stageDir, "manifest.json"))).toMatchObject({
			packages: [],
			publishOrder: ["root"],
		});
		expect(readFileSync(join(plan.stageDir, "root", "LICENSE"), "utf8")).toBe("test license\n");
	});

	it("ships crust.external names as root dependencies, in crust.external order", async () => {
		const plan = createPlan(
			tmpDir,
			{
				name: "@scope/node-cli",
				version: "0.3.0",
				dependencies: {
					crustjs: "^1.0.0",
					"better-sqlite3": "^12.0.0",
					typescript: "7.0.2",
					// Registry, alias, hosted, and remote tarball specs install anywhere.
					tilde: "~1.2.0",
					alias: "npm:other@^1.0.0",
					hosted: "github:user/repo",
					hostedRepo: "user/repo.tgz",
					hostedRef: "npm/cli#release.tar",
					remote: "https://example.com/remote.tgz",
				},
			},
			{
				runtime: "node",
				external: [
					"typescript",
					"better-sqlite3",
					"tilde",
					"alias",
					"hosted",
					"hostedRepo",
					"hostedRef",
					"remote",
				],
			},
		);

		await runDistributeBuild(plan, rootOnlyDistribution, io);

		const { dependencies } = readJsonObject(join(plan.stageDir, "root", "package.json"));
		expect(dependencies).toEqual({
			typescript: "7.0.2",
			"better-sqlite3": "^12.0.0",
			tilde: "~1.2.0",
			alias: "npm:other@^1.0.0",
			hosted: "github:user/repo",
			hostedRepo: "user/repo.tgz",
			hostedRef: "npm/cli#release.tar",
			remote: "https://example.com/remote.tgz",
		});
		expect(Object.keys(dependencies ?? {})).toEqual([
			"typescript",
			"better-sqlite3",
			"tilde",
			"alias",
			"hosted",
			"hostedRepo",
			"hostedRef",
			"remote",
		]);
	});

	it("copies common license variants into every package", async () => {
		rmSync(join(tmpDir, "LICENSE"));
		writeFileSync(join(tmpDir, "LICENCE.md"), "variant license\n");
		const plan = createPlan(tmpDir, { name: "@scope/my-cli", version: "0.1.0" });

		await runDistributeBuild(plan, bunDistribution(), io);

		expect(readFileSync(join(plan.stageDir, "root", "LICENCE.md"), "utf8")).toBe(
			"variant license\n",
		);
		expect(readFileSync(join(plan.stageDir, "darwin-arm64", "LICENCE.md"), "utf8")).toBe(
			"variant license\n",
		);
	});

	it("writes manifest.json only after every command of every target compiles", async () => {
		writeFileSync(join(tmpDir, "src", "admin.ts"), "export {};\n");
		const plan = createPlan(
			tmpDir,
			{ name: "my-cli", version: "0.1.0" },
			{
				entries: [
					{ command: "cli", entryPath: join(tmpDir, "src", "cli.ts") },
					{ command: "admin", entryPath: join(tmpDir, "src", "admin.ts") },
				],
			},
		);
		await expect(
			runDistributeBuild(
				plan,
				bunDistribution(["bun-darwin-arm64", "bun-linux-x64"], failAdminLinux),
				io,
			),
		).rejects.toThrow(/compile failed/);
		expect(existsSync(join(plan.stageDir, "darwin-arm64", "bin", "admin-bun-darwin-arm64"))).toBe(
			true,
		);
		expect(existsSync(join(plan.stageDir, "linux-x64", "bin", "cli-bun-linux-x64"))).toBe(true);
		expect(existsSync(join(plan.stageDir, "manifest.json"))).toBe(false);
	});

	it("records each bin's Build Report in the manifest, and omits the field when hooks did not run", async () => {
		const plan = createPlan(tmpDir, { name: "my-cli", version: "0.1.0" });
		const build = {
			"test-cli": {
				extensions: [{ id: "crust:man", files: ["man/test-cli.1"] }],
			},
		} satisfies Record<string, BuildReport>;

		await runDistributeBuild({ ...plan, validate: true }, bunDistribution(), io, build);
		expect(readJsonObject(join(plan.stageDir, "manifest.json")).build).toEqual(build);

		// --no-validate: hooks skipped, so the manifest must not claim they ran.
		await runDistributeBuild(plan, bunDistribution(), io, undefined);
		expect(readJsonObject(join(plan.stageDir, "manifest.json"))).not.toHaveProperty("build");
	});

	it("stages Extension artifact directories into root and platform packages without wiping them", async () => {
		const plan = createPlan(
			tmpDir,
			{ name: "artifact-stage-cli", version: "0.1.0" },
			{ validate: true },
		);
		mkdirSync(join(plan.outDir, "man"), { recursive: true });
		mkdirSync(join(plan.outDir, "skills", "x"), { recursive: true });
		writeFileSync(join(plan.outDir, "man", "x.1"), ".Dd generated\n");
		writeFileSync(join(plan.outDir, "skills", "x", "SKILL.md"), "skill\n");

		await runDistributeBuild(plan, bunDistribution(), io);

		const rootPackage = readJsonObject(join(plan.stageDir, "root", "package.json"));
		expect(rootPackage.files).toEqual(["bin", "man", "skills"]);
		expect(rootPackage.man).toEqual(["./man/x.1"]);
		expect(readFileSync(join(plan.stageDir, "root", "man", "x.1"), "utf8")).toBe(".Dd generated\n");
		expect(
			readFileSync(join(plan.stageDir, "darwin-arm64", "bin", "skills", "x", "SKILL.md"), "utf8"),
		).toBe("skill\n");
		expect(readFileSync(join(plan.outDir, "man", "x.1"), "utf8")).toBe(".Dd generated\n");
	});

	it("copies artifact symlinks as links instead of following them out of the project", async () => {
		const plan = createPlan(
			tmpDir,
			{ name: "artifact-stage-cli", version: "0.1.0" },
			{ validate: true },
		);
		mkdirSync(join(plan.outDir, "skills"), { recursive: true });
		// Artifact trees are not containment-checked, so a link to an external file
		// must not have its contents copied into the staged packages.
		symlinkSync(join(tmpDir, "LICENSE"), join(plan.outDir, "skills", "leak"), "file");
		// A relative link must stay relative so it still resolves after install,
		// when .crust/artifacts no longer exists.
		writeFileSync(join(plan.outDir, "skills", "SKILL.md"), "skill\n");
		symlinkSync("SKILL.md", join(plan.outDir, "skills", "alias.md"), "file");

		await runDistributeBuild(plan, bunDistribution(), io);

		for (const skills of [
			join(plan.stageDir, "root", "skills"),
			join(plan.stageDir, "darwin-arm64", "bin", "skills"),
		]) {
			expect(readlinkSync(join(skills, "leak"))).toBe(join(tmpDir, "LICENSE"));
			expect(readlinkSync(join(skills, "alias.md"))).toBe("SKILL.md");
		}
	});

	it("rejects a case-variant reserved bin artifact directory before compiling", async () => {
		const plan = createPlan(
			tmpDir,
			{ name: "artifact-stage-cli", version: "0.1.0" },
			{ validate: true },
		);
		mkdirSync(join(plan.outDir, "Bin"), { recursive: true });
		const compiled: Array<string> = [];
		const execute = async (_entryPath: string, outfilePath: string) => {
			compiled.push(outfilePath);
		};
		await expect(runDistributeBuild(plan, bunDistribution(undefined, execute), io)).rejects.toThrow(
			'Artifact directory "Bin"',
		);
		expect(compiled).toEqual([]);
	});

	it("stages crust.include directories beside Extension artifacts", async () => {
		const outDir = join(tmpDir, ".crust", "artifacts");
		mkdirSync(join(outDir, "skills"), { recursive: true });
		mkdirSync(join(tmpDir, "templates", "base"), { recursive: true });
		mkdirSync(join(tmpDir, "assets"), { recursive: true });
		writeFileSync(join(tmpDir, "templates", "base", "README.md"), "template\n");
		writeFileSync(join(tmpDir, "assets", "logo.txt"), "logo\n");
		const packageJson = { name: "include-cli", version: "0.1.0" };
		const include = ["templates", "./assets"];

		const bunPlan = createPlan(tmpDir, packageJson, { validate: true, include });
		await runDistributeBuild(bunPlan, bunDistribution(), io);
		expect(readJsonObject(join(bunPlan.stageDir, "root", "package.json")).files).toEqual([
			"bin",
			"skills",
			"templates",
			"assets",
		]);
		expect(
			readFileSync(join(bunPlan.stageDir, "root", "templates", "base", "README.md"), "utf8"),
		).toBe("template\n");
		expect(
			readFileSync(join(bunPlan.stageDir, "darwin-arm64", "bin", "assets", "logo.txt"), "utf8"),
		).toBe("logo\n");

		// Root-only packages have no platform bin to copy into; the root copy is the only one.
		const nodePlan = createPlan(tmpDir, packageJson, {
			stageDir: join(tmpDir, ".node-stage"),
			include,
		});
		await runDistributeBuild(nodePlan, rootOnlyDistribution, io);
		expect(readJsonObject(join(nodePlan.stageDir, "root", "package.json")).files).toEqual([
			"bin",
			"templates",
			"assets",
		]);
		expect(existsSync(join(nodePlan.stageDir, "root", "assets", "logo.txt"))).toBe(true);
		expect(existsSync(join(nodePlan.stageDir, "darwin-arm64"))).toBe(false);
	});

	it("rejects crust.include entries that escape cwd, are missing, or collide", async () => {
		mkdirSync(join(tmpDir, ".crust", "artifacts", "skills"), { recursive: true });
		mkdirSync(join(tmpDir, "skills"), { recursive: true });
		mkdirSync(join(tmpDir, "bin"), { recursive: true });
		mkdirSync(join(tmpDir, ".crust", "nested"), { recursive: true });
		mkdirSync(join(tmpDir, "skills", "sub"), { recursive: true });
		mkdirSync(join(tmpDir, "assets"), { recursive: true });
		symlinkSync(tmpdir(), join(tmpDir, "escape"), "dir");
		// Nested escapes: a symlinked file directly inside the include dir, and one
		// only reachable through an in-project symlinked directory.
		mkdirSync(join(tmpDir, "templates", "deep"), { recursive: true });
		symlinkSync(join(tmpDir, "LICENSE"), join(tmpDir, "templates", "ok.txt"), "file");
		symlinkSync(tmpdir(), join(tmpDir, "templates", "deep", "leak"), "dir");
		mkdirSync(join(tmpDir, "hop", "real"), { recursive: true });
		symlinkSync(join(tmpDir, "templates", "deep"), join(tmpDir, "hop", "real", "via"), "dir");
		mkdirSync(join(tmpDir, "hopper"));
		symlinkSync(join(tmpDir, "hop", "real"), join(tmpDir, "hopper", "link"), "dir");
		const stage = (include: Array<string>, validate = false, stageDir = join(tmpDir, ".crust")) =>
			runDistributeBuild(
				createPlan(
					tmpDir,
					{ name: "include-cli", version: "0.1.0" },
					{ validate, stageDir, include },
				),
				bunDistribution(),
				io,
			);

		await expect(stage(["../outside"])).rejects.toThrow("inside the project root");
		await expect(stage([join(tmpDir, "src")])).rejects.toThrow("inside the project root");
		await expect(stage(["."])).rejects.toThrow("inside the project root");
		await expect(stage(["missing"])).rejects.toThrow("is not a directory");
		await expect(stage(["src/cli.ts"])).rejects.toThrow("is not a directory");
		await expect(stage([".crust/nested"])).rejects.toThrow("overlaps the build output directory");
		await expect(stage(["assets"], false, join(tmpDir, "assets", "npm"))).rejects.toThrow(
			"overlaps the build output directory",
		);
		await expect(stage(["escape"])).rejects.toThrow("resolves outside the project root");
		await expect(stage(["templates"])).rejects.toThrow(
			`resolves outside the project root: ${join("templates", "deep", "leak")}`,
		);
		await expect(stage(["hopper"])).rejects.toThrow(
			`resolves outside the project root: ${join("hopper", "link", "via", "leak")}`,
		);
		await expect(stage(["bin"])).rejects.toThrow("generated npm bin directory");
		await expect(stage(["src", "src"])).rejects.toThrow("already staged");
		await expect(stage(["skills"], true)).rejects.toThrow("Extension artifact directory");
		await expect(stage(["skills/sub"], true)).rejects.toThrow('overlaps "skills"');
	});

	it("rejects a crust.include symlink into the previous or the new build output", async () => {
		// The previous release, which the build replaces once the new stage is complete.
		mkdirSync(join(tmpDir, ".crust", "root", "bin"), { recursive: true });
		writeFileSync(join(tmpDir, ".crust", "root", "bin", "old.js"), "previous release\n");
		mkdirSync(join(tmpDir, "linked-dir"));
		symlinkSync(join(tmpDir, ".crust"), join(tmpDir, "linked-dir", "previous"), "dir");
		mkdirSync(join(tmpDir, "linked-file"));
		symlinkSync(
			join(tmpDir, ".crust", "root", "bin", "old.js"),
			join(tmpDir, "linked-file", "old.js"),
			"file",
		);
		mkdirSync(join(tmpDir, "linked-stage"));
		symlinkSync(join(tmpDir, ".crust.lock"), join(tmpDir, "linked-stage", "lock"), "dir");
		const stageDir = join(tmpDir, ".crust.lock", "stage");
		mkdirSync(stageDir, { recursive: true });
		for (const include of ["linked-dir", "linked-file", "linked-stage"]) {
			const plan = createPlan(
				tmpDir,
				{ name: "include-cli", version: "0.1.0" },
				{ stageDir, include: [include] },
			);
			await expect(runDistributeBuild(plan, bunDistribution(), io)).rejects.toThrow(
				`package.json crust.include entry ${JSON.stringify(include)} overlaps the build output directory`,
			);
		}
		expect(existsSync(join(stageDir, "root"))).toBe(false);
	});

	it("rejects a crust.include symlink to the lock on a first build, before the stage exists", async () => {
		// What build has made by then without --validate: the lock, and no .crust/ or stage yet.
		mkdirSync(join(tmpDir, ".crust.lock"));
		mkdirSync(join(tmpDir, "assets"));
		symlinkSync(join("..", ".crust.lock"), join(tmpDir, "assets", "link"), "dir");
		const stageDir = join(tmpDir, ".crust.lock", "stage");
		const plan = createPlan(
			tmpDir,
			{ name: "include-cli", version: "0.1.0" },
			{ stageDir, include: ["assets"] },
		);
		await expect(runDistributeBuild(plan, bunDistribution(), io)).rejects.toThrow(
			'package.json crust.include entry "assets" overlaps the build output directory',
		);
	});

	it.skipIf(!caseInsensitive(tmpdir()))(
		"rejects a crust.include symlink to another spelling of .crust/",
		async () => {
			mkdirSync(join(tmpDir, ".crust", "root"), { recursive: true });
			mkdirSync(join(tmpDir, "assets"));
			symlinkSync(join("..", ".CRUST"), join(tmpDir, "assets", "previous"), "dir");
			const plan = createPlan(
				tmpDir,
				{ name: "include-cli", version: "0.1.0" },
				{ stageDir: join(tmpDir, ".crust.lock", "stage"), include: ["assets"] },
			);
			await expect(runDistributeBuild(plan, bunDistribution(), io)).rejects.toThrow(
				'package.json crust.include entry "assets" overlaps the build output directory',
			);
		},
	);

	it("rejects crust.include files that npm leaves out of published packages", async () => {
		const base = join(tmpDir, "templates", "base");
		mkdirSync(base, { recursive: true });
		// npm matches the three names ignoring case on every OS. The junk it also drops
		// (.DS_Store, a swap file, *.orig) is not the author's to rename.
		const dropped = [".gitignore", ".npmrc", ".NPMIGNORE"];
		for (const name of [
			...dropped,
			"_gitignore",
			".env",
			".DS_Store",
			".README.md.swp",
			"merge.orig",
		]) {
			writeFileSync(join(base, name), "\n");
		}
		const compiled: Array<string> = [];
		const execute = async (_entryPath: string, outfilePath: string) => {
			compiled.push(outfilePath);
		};
		const plan = createPlan(
			tmpDir,
			{ name: "include-cli", version: "0.1.0" },
			{ include: ["templates"] },
		);

		const error = await runDistributeBuild(plan, bunDistribution(undefined, execute), io).then(
			() => undefined,
			(error_: unknown) => error_,
		);
		expect(error).toBeInstanceOf(Error);
		if (!(error instanceof Error)) {
			throw error;
		}
		const listed = error.message
			.split("\n")
			.filter((line) => line.startsWith("  templates"))
			.map((line) => line.trim().replaceAll("\\", "/"))
			.toSorted();
		expect(listed).toEqual(dropped.map((name) => `templates/base/${name}`).toSorted());
		expect(error.message).toContain("_gitignore");
		expect(compiled).toEqual([]);

		for (const name of dropped) {
			rmSync(join(base, name));
		}
		await runDistributeBuild(plan, bunDistribution(), io);
		expect(existsSync(join(plan.stageDir, "root", "templates", "base", "_gitignore"))).toBe(true);
	});

	// Directory pairs live under different parents (or are created with recursive
	// mkdir) so the fixture is the same on case-sensitive and case-insensitive hosts.
	it("rejects case-only crust.include collisions before compiling", async () => {
		const outDir = join(tmpDir, ".crust", "artifacts");
		mkdirSync(join(outDir, "assets"), { recursive: true });
		writeFileSync(join(outDir, "assets", "config.json"), "hook\n");
		mkdirSync(join(outDir, "skills"), { recursive: true });
		mkdirSync(join(tmpDir, "Assets", "sub"), { recursive: true });
		mkdirSync(join(tmpDir, "assets", "sub"), { recursive: true });
		writeFileSync(join(tmpDir, "Assets", "config.json"), "include\n");
		mkdirSync(join(tmpDir, "Skills", "sub"), { recursive: true });
		mkdirSync(join(tmpDir, "Bin"), { recursive: true });
		const compiled: Array<string> = [];
		const execute = async (_entryPath: string, outfilePath: string) => {
			compiled.push(outfilePath);
		};
		const stage = (include: Array<string>, validate = false) =>
			runDistributeBuild(
				createPlan(tmpDir, { name: "include-cli", version: "0.1.0" }, { validate, include }),
				bunDistribution(undefined, execute),
				io,
			);

		await expect(stage(["Bin"])).rejects.toThrow(
			'crust.include entry "Bin" conflicts with the generated npm bin directory',
		);
		await expect(stage(["Assets"], true)).rejects.toThrow(
			'crust.include entry "Assets" overlaps "assets"',
		);
		await expect(stage(["Skills/sub"], true)).rejects.toThrow(
			'crust.include entry "Skills/sub" overlaps "skills"',
		);
		await expect(stage(["Assets", "assets"])).rejects.toThrow(
			'crust.include entry "assets" overlaps "Assets"',
		);
		await expect(stage(["assets/sub", "Assets"])).rejects.toThrow(
			'crust.include entry "Assets" overlaps "assets/sub"',
		);
		expect(compiled).toEqual([]);
		expect(readFileSync(join(outDir, "assets", "config.json"), "utf8")).toBe("hook\n");
	});

	it("returns the generated package.json files, launchers, and compiled commands in staging order", async () => {
		const plan = createPlan(
			tmpDir,
			{ name: "@scope/cli", version: "0.1.0" },
			{
				entries: [
					{ command: "one", entryPath: join(tmpDir, "src", "cli.ts") },
					{ command: "two", entryPath: join(tmpDir, "src", "cli.ts") },
				],
			},
		);
		const root = join(plan.stageDir, "root");
		const linux = join(plan.stageDir, "linux-x64");
		const artifacts = await runDistributeBuild(
			plan,
			bunDistribution(["bun-linux-x64", "bun-windows-x64"]),
			io,
		);
		expect(artifacts).toEqual([
			{ kind: "package-json", path: join(root, "package.json") },
			{ kind: "package-json", path: join(linux, "package.json"), target: "bun-linux-x64" },
			{
				kind: "package-json",
				path: join(plan.stageDir, "windows-x64", "package.json"),
				target: "bun-windows-x64",
			},
			{ kind: "launcher", path: join(root, "bin", "one.js"), command: "one" },
			{ kind: "launcher", path: join(root, "bin", "two.js"), command: "two" },
			{
				kind: "executable",
				path: join(linux, "bin", "one-bun-linux-x64"),
				command: "one",
				target: "bun-linux-x64",
			},
			{
				kind: "executable",
				path: join(linux, "bin", "two-bun-linux-x64"),
				command: "two",
				target: "bun-linux-x64",
			},
			{
				kind: "executable",
				path: join(plan.stageDir, "windows-x64", "bin", "one-bun-windows-x64.exe"),
				command: "one",
				target: "bun-windows-x64",
			},
			{
				kind: "executable",
				path: join(plan.stageDir, "windows-x64", "bin", "two-bun-windows-x64.exe"),
				command: "two",
				target: "bun-windows-x64",
			},
		]);
		for (const { path } of artifacts) {
			expect(existsSync(path), path).toBe(true);
		}

		const nodePlan = createPlan(
			tmpDir,
			{ name: "cli", version: "0.1.0" },
			{ stageDir: join(tmpDir, ".node-stage") },
		);
		expect(await runDistributeBuild(nodePlan, rootOnlyDistribution, io)).toEqual([
			{ kind: "package-json", path: join(nodePlan.stageDir, "root", "package.json") },
			{
				kind: "bundle",
				path: join(nodePlan.stageDir, "root", "bin", "test-cli.js"),
				command: "test-cli",
			},
		]);
	});

	it("carries package.json exports into the root package only when every target is staged", async () => {
		mkdirSync(join(tmpDir, "dist"), { recursive: true });
		writeFileSync(join(tmpDir, "dist", "index.js"), "export const build = 1;\n");
		writeFileSync(join(tmpDir, "dist", "index.d.ts"), "export declare const build: number;\n");
		const stageDir = join(tmpDir, ".crust");
		const stage = (exports: JsonValue | undefined, include = ["dist"]) => {
			// The build command stages into an empty directory; do the same so no earlier copy lingers.
			rmSync(stageDir, { recursive: true, force: true });
			const packageJson: IdentifiedPackageJson = {
				name: "lib-cli",
				version: "0.1.0",
				type: "module",
			};
			if (exports !== undefined) {
				packageJson.exports = exports;
			}
			return runDistributeBuild(
				createPlan(tmpDir, packageJson, { include }),
				bunDistribution(),
				io,
			);
		};
		const rootPackage = () => readJsonObject(join(stageDir, "root", "package.json"));
		const platformPackage = () => readJsonObject(join(stageDir, "darwin-arm64", "package.json"));

		// Without exports the staged manifests are exactly what they were before.
		await stage(undefined);
		expect(rootPackage()).not.toHaveProperty("exports");

		const exports = {
			".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
			"./package.json": "./package.json",
			"./internal": null,
		};
		await stage(exports);
		expect(rootPackage().exports).toEqual(exports);
		expect(platformPackage()).not.toHaveProperty("exports");
		await stage({ node: { import: "./dist/index.js" }, default: "./dist/index.js" });
		expect(rootPackage().exports).toEqual({
			node: { import: "./dist/index.js" },
			default: "./dist/index.js",
		});

		// Targets must be staged files: not source that stays behind, not patterns, not escapes.
		await expect(stage({ ".": "./src/index.ts" })).rejects.toThrow(
			`exports target "./src/index.ts" (.) is not a staged file: ${join(stageDir, "root", "src", "index.ts")}`,
		);
		await expect(stage({ ".": "./dist/index.js" }, [])).rejects.toThrow("is not a staged file");
		await expect(stage({ ".": "./dist" })).rejects.toThrow("is not a staged file");
		await expect(stage({ "./*": "./dist/*.js" })).rejects.toThrow("uses a pattern");
		await expect(stage({ ".": "dist/index.js" })).rejects.toThrow("./-relative path");
		await expect(stage({ ".": "./../LICENSE" })).rejects.toThrow("./-relative path");
		// Node rejects these targets (ERR_INVALID_PACKAGE_TARGET) even though they resolve to staged files.
		for (const target of [
			"./dist/../dist/index.js",
			"./dist/./index.js",
			"./dist//index.js",
			"./dist/%2E%2E/dist/index.js",
			"./node_modules/dist/index.js",
		]) {
			await expect(stage({ ".": target })).rejects.toThrow("path segment Node rejects");
		}
		await expect(stage({ ".": ["./dist/index.js"] })).rejects.toThrow(
			"must be a path, null, or a conditions object",
		);
		await expect(stage({ ".": "./dist/index.js", import: "./dist/index.js" })).rejects.toThrow(
			'mixes condition "import" with subpath keys',
		);
		await expect(stage({ ".": { "./nested": "./dist/index.js" } })).rejects.toThrow(
			'mixes subpath "./nested" into a conditions object',
		);
		expect(existsSync(join(stageDir, "manifest.json"))).toBe(false);
	});

	it("carries publishable peerDependencies into the root package only", async () => {
		const stageDir = join(tmpDir, ".crust");
		const stage = (fields: Record<string, JsonValue>) => {
			rmSync(stageDir, { recursive: true, force: true });
			return runDistributeBuild(
				createPlan(tmpDir, { name: "lib-cli", version: "0.1.0", ...fields }, {}),
				bunDistribution(),
				io,
			);
		};
		const rootPackage = () => readJsonObject(join(stageDir, "root", "package.json"));
		const platformPackage = () => readJsonObject(join(stageDir, "darwin-arm64", "package.json"));

		await stage({
			peerDependencies: { crustjs: "^0.3.5" },
			peerDependenciesMeta: { crustjs: { optional: true } },
		});
		expect(rootPackage().peerDependencies).toEqual({ crustjs: "^0.3.5" });
		expect(rootPackage().peerDependenciesMeta).toEqual({ crustjs: { optional: true } });
		expect(platformPackage()).not.toHaveProperty("peerDependencies");
		expect(platformPackage()).not.toHaveProperty("peerDependenciesMeta");

		await stage({ peerDependencies: { crustjs: "^0.3.5" } });
		expect(rootPackage()).not.toHaveProperty("peerDependenciesMeta");

		for (const range of ["user/repo.tgz", "npm/cli#release.tar"]) {
			await stage({ peerDependencies: { hosted: range } });
			expect(rootPackage().peerDependencies).toEqual({ hosted: range });
		}

		// Staged manifests publish as written, so workspace, catalog, and local ranges must not leak.
		for (const range of [
			"workspace:^",
			"catalog:",
			"catalog:peers",
			"file:../crustjs",
			"link:../crustjs",
			"portal:../crustjs",
			"../crustjs",
			"crustjs.tar.gz",
		]) {
			await expect(stage({ peerDependencies: { crustjs: range } })).rejects.toThrow(
				`peerDependencies["crustjs"] must be a publishable range, not ${JSON.stringify(range)}`,
			);
			expect(existsSync(join(stageDir, "manifest.json"))).toBe(false);
		}
		await expect(stage({ peerDependencies: ["crustjs"] })).rejects.toThrow(
			"peerDependencies must be an object",
		);
		await expect(stage({ peerDependencies: { crustjs: 1 } })).rejects.toThrow(
			"must be a publishable range",
		);
		await expect(
			stage({ peerDependencies: { a: "^1" }, peerDependenciesMeta: { b: { optional: true } } }),
		).rejects.toThrow('peerDependenciesMeta["b"] has no matching peerDependencies entry');
		await expect(
			stage({ peerDependencies: { a: "^1" }, peerDependenciesMeta: "optional" }),
		).rejects.toThrow("peerDependenciesMeta must be an object");
	});

	it("gives binary roots the launcher's engines.node and keeps it off platform packages", async () => {
		mkdirSync(join(tmpDir, "dist"), { recursive: true });
		writeFileSync(join(tmpDir, "dist", "index.js"), "export const build = 1;\n");
		const stageDir = join(tmpDir, ".crust");
		const nodeDistribution: Distribution<NodeTarget> = {
			table: NODE_TARGETS,
			targets: ["linux-x64", "win-x64"],
			embeddedRuntimeVersion: "26.10.0",
			execute: fakeExecutor,
		};
		const stage = (
			fields: Record<string, JsonValue>,
			runtime: DistributeBuildPlan["runtime"] = "node",
			distribution: Distribution<NodeTarget> = nodeDistribution,
		) => {
			rmSync(stageDir, { recursive: true, force: true });
			return runDistributeBuild(
				createPlan(
					tmpDir,
					{ name: "node-cli", version: "0.1.0", type: "module", ...fields },
					{ runtime, include: ["dist"] },
				),
				distribution,
				io,
			);
		};
		const staged = (dir: string) => readJsonObject(join(stageDir, dir, "package.json"));

		// engines.node constrained the builder Node that every binary embeds; users need only the
		// launcher's Node, which needs execve.
		const engines = { node: ">=20", bun: ">=1.4.0" };
		const source = { engines, description: "CLI", license: "MIT" };
		await stage(source);
		expect(staged("root")).toMatchObject({
			engines: { bun: ">=1.4.0", node: ">=24" },
			description: "CLI",
			license: "MIT",
		});
		for (const dir of ["linux-x64", "windows-x64"]) {
			expect(staged(dir)).toMatchObject({
				engines: { bun: ">=1.4.0" },
				description: "CLI",
				license: "MIT",
			});
			expect(staged(dir).engines).not.toHaveProperty("node");
		}
		expect(engines).toEqual({ node: ">=20", bun: ">=1.4.0" });
		await stage({ engines: { node: ">=20" } });
		expect(staged("root").engines).toEqual({ node: ">=24" });
		expect(staged("linux-x64")).not.toHaveProperty("engines");

		// A library's consumers import the staged exports on their own Node, so the root keeps its range.
		await stage({ ...source, exports: { ".": "./dist/index.js" } });
		expect(staged("root").engines).toEqual(engines);
		expect(staged("linux-x64").engines).toEqual({ bun: ">=1.4.0" });
		// Without a project range, the root still needs the launcher's Node.
		await stage({ engines: { bun: ">=1.4.0" }, exports: { ".": "./dist/index.js" } });
		expect(staged("root").engines).toEqual({ bun: ">=1.4.0", node: ">=24" });
		// Node resolves `exports: null` like no exports, so the root is still binary-only.
		await stage({ ...source, exports: null });
		expect(staged("root").engines).toEqual({ bun: ">=1.4.0", node: ">=24" });
		expect(staged("root")).not.toHaveProperty("exports");

		// Node runtime packages keep engines as written.
		await stage(source, "node", { execute: fakeExecutor });
		expect(staged("root").engines).toEqual(engines);
		// A Bun binary embeds Bun, so neither its root nor its platform packages ask users for one.
		const stageBun = (fields: Record<string, JsonValue>) => {
			rmSync(stageDir, { recursive: true, force: true });
			return runDistributeBuild(
				createPlan(tmpDir, { name: "node-cli", version: "0.1.0", ...source, ...fields }),
				bunDistribution(["bun-linux-x64"]),
				io,
			);
		};
		await stageBun({});
		expect(staged("root").engines).toEqual({ node: ">=24" });
		expect(staged("linux-x64").engines).toEqual({ node: ">=20" });
		await stageBun({ engines: { bun: ">=1.4.0" } });
		expect(staged("linux-x64")).not.toHaveProperty("engines");
	});
});

/** Whether `dir`'s volume ignores letter case, as macOS and Windows volumes usually do. */
function caseInsensitive(dir: string): boolean {
	const probe = mkdtempSync(join(dir, "crust-case-"));
	try {
		return existsSync(join(dir, basename(probe).toUpperCase()));
	} finally {
		rmSync(probe, { recursive: true });
	}
}

describe("validatePackageIdentity", () => {
	// The rules of validate-npm-package-name for a new package, which npm applies on publish.
	it("accepts the names npm accepts for a new package", () => {
		for (const name of [
			"my-cli",
			"my.cli",
			"my_cli",
			"1up",
			"@acme/tool",
			"@acme/_tool",
			"ws",
			"undici",
			"bun",
			"@a.b/c",
		]) {
			expect(() =>
				validatePackageIdentity({ name, version: "1.0.0" }, "package.json"),
			).not.toThrow();
		}
	});

	it("rejects the names npm refuses for a new package", () => {
		for (const name of [
			"",
			"@acme",
			"@acme/",
			"@acme/.tool",
			"../../evil",
			"a/b",
			".tool",
			"_tool",
			"-tool",
			" tool",
			"Tool",
			"my~cli",
			"my cli",
			"node_modules",
			"favicon.ico",
			"http",
			"x".repeat(215),
			// A JSON string may escape a lone surrogate, which encodeURIComponent throws on.
			"A\ud800",
			"a\ud800",
		]) {
			expect(() => validatePackageIdentity({ name, version: "1.0.0" }, "package.json")).toThrow(
				"package.json name field must be an npm package name",
			);
		}
	});
});
