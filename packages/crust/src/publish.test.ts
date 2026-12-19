import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { JsonObject } from "@crustjs/utils/json";
// oxlint-disable-next-line import/no-namespace -- `vi.spyOn` replaces `which` and `runProcess` on the module object.
import * as processUtils from "@crustjs/utils/process";
import type { RunProcessResult } from "@crustjs/utils/process";
import { Crust } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { defined } from "../tests/helpers.ts";
import { build } from "./build.ts";
import { publishCommand } from "./commands/publish.ts";
import type { DistributionManifest } from "./distribute.ts";
import {
	assertStageMatchesProject,
	publishStagedPackages,
	readPublishManifest,
	validatePublishManifest,
} from "./publish.ts";

const io = { stdout: () => {}, stderr: () => {} };

const ok: RunProcessResult = { exitCode: 0, stdout: "", stderr: "" };

/** Real `npm view <spec> version --json` shapes (npm 11): exists => quoted version, exit 0. */
function viewExists(spec: string): RunProcessResult {
	return { exitCode: 0, stdout: `"${spec.slice(spec.lastIndexOf("@") + 1)}"\n`, stderr: "" };
}

function viewError(code: string, spec: string): RunProcessResult {
	const version = spec.slice(spec.lastIndexOf("@") + 1);
	const summary =
		code === "E404" ? `No match found for version ${version}` : `${code} while fetching ${spec}`;
	return {
		exitCode: 1,
		stdout: `{\n  "error": {\n    "code": "${code}",\n    "summary": "${summary}",\n    "detail": "..."\n  }\n}\n`,
		stderr: `npm error code ${code}`,
	};
}

/** `npm config get dry-run` printing `value`, as npm prints the setting it read. */
function dryRunSetting(value: string): RunProcessResult {
	return { exitCode: 0, stdout: `${value}\n`, stderr: "" };
}

type NpmHandlers = {
	view?: (spec: string, dir: string, args: Array<string>) => RunProcessResult;
	config?: (dir: string, args: Array<string>) => RunProcessResult;
	publish?: (dir: string, args: Array<string>) => RunProcessResult;
};

/** Default: every version is missing (E404), dry-run is off, and every publish succeeds. */
function mockNpm(handlers: NpmHandlers = {}) {
	return vi.fn(async (dir: string, args: Array<string>): Promise<RunProcessResult> => {
		if (args[0] === "config") {
			return (handlers.config ?? (() => dryRunSetting("false")))(dir, args);
		}
		if (args[0] === "view") {
			return (handlers.view ?? ((spec) => viewError("E404", spec)))(
				defined(args[1], "the package spec npm view was given"),
				dir,
				args,
			);
		}
		return (handlers.publish ?? (() => ok))(dir, args);
	});
}

function publishCalls(runNpm: ReturnType<typeof mockNpm>): Array<string> {
	return runNpm.mock.calls.filter(([, args]) => args[0] === "publish").map(([dir]) => dir);
}

function writeStageFixture(tmpDir: string, manifest: DistributionManifest) {
	mkdirSync(join(tmpDir, "root", "bin"), { recursive: true });
	const rootPackage: JsonObject = {
		name: manifest.root.name,
		version: manifest.version,
		bin: Object.fromEntries(manifest.root.bins.map((command) => [command, `bin/${command}.js`])),
	};
	// Mirrors distribute.ts: a root-only package has no optionalDependencies field at all.
	if (manifest.packages.length > 0) {
		rootPackage.optionalDependencies = Object.fromEntries(
			manifest.packages.map((pkg) => [pkg.name, manifest.version]),
		);
	}
	writeFileSync(join(tmpDir, "root", "package.json"), JSON.stringify(rootPackage, null, 2));
	for (const command of manifest.root.bins) {
		writeFileSync(join(tmpDir, "root", "bin", `${command}.js`), "// launcher\n");
	}
	for (const file of manifest.root.beside ?? []) {
		writeFileSync(join(tmpDir, "root", "bin", file), "// bundle\n");
	}

	for (const pkg of manifest.packages) {
		mkdirSync(join(tmpDir, pkg.dir, "bin"), { recursive: true });
		for (const file of Object.values(pkg.bins)) {
			writeFileSync(join(tmpDir, pkg.dir, file), "binary");
		}
		const platformPackage: JsonObject = {
			name: pkg.name,
			version: manifest.version,
			os: [pkg.os],
			cpu: [pkg.cpu],
		};
		if (pkg.libc) {
			platformPackage.libc = [pkg.libc];
		}
		writeFileSync(join(tmpDir, pkg.dir, "package.json"), JSON.stringify(platformPackage, null, 2));
	}

	writeFileSync(join(tmpDir, "manifest.json"), JSON.stringify(manifest, null, 2));
}

describe("publish manifest validation", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-publish-"));
	const manifest: DistributionManifest = {
		version: "1.2.3",
		runtime: "bun",
		artifact: "binary",
		embeddedRuntimeVersion: "1.4.2",
		root: { name: "@scope/demo", dir: "root", bins: ["demo", "demo-admin"] },
		packages: [
			{
				target: "linux-x64",
				name: "@scope/demo-linux-x64",
				dir: "linux-x64",
				os: "linux",
				cpu: "x64",
				libc: "glibc",
				bins: {
					demo: "bin/demo-bun-linux-x64",
					"demo-admin": "bin/demo-admin-bun-linux-x64",
				},
			},
			{
				target: "darwin-arm64",
				name: "@scope/demo-darwin-arm64",
				dir: "darwin-arm64",
				os: "darwin",
				cpu: "arm64",
				bins: {
					demo: "bin/demo-bun-darwin-arm64",
					"demo-admin": "bin/demo-admin-bun-darwin-arm64",
				},
			},
		],
		publishOrder: ["linux-x64", "darwin-arm64", "root"],
		build: { demo: { extensions: [] } },
	};

	beforeEach(() => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(tmpDir, { recursive: true });
		writeStageFixture(tmpDir, manifest);
	});

	afterEach(() => {
		rmSync(tmpDir, { recursive: true, force: true });
	});

	it("names the corrupt staged file and asks for a rebuild", () => {
		const manifestPath = join(tmpDir, "manifest.json");
		writeFileSync(manifestPath, "{");
		expect(() => readPublishManifest(tmpDir)).toThrow(`Invalid JSON in ${manifestPath}: `);
		expect(() => readPublishManifest(tmpDir)).toThrow("Run `crust build` again.");

		writeStageFixture(tmpDir, manifest);
		const packageJsonPath = join(tmpDir, "linux-x64", "package.json");
		writeFileSync(packageJsonPath, "");
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(
			`Invalid JSON in ${packageJsonPath}: `,
		);
	});

	it("rejects a stage whose name or version no longer matches the project package.json", () => {
		const projectDir = join(tmpDir, "project");
		mkdirSync(projectDir);
		const writeProject = (pkg: JsonObject) =>
			writeFileSync(join(projectDir, "package.json"), JSON.stringify(pkg));

		const targets = ["bun-darwin-arm64", "bun-linux-x64"];
		writeProject({ name: "@scope/demo", version: "1.2.3", private: false, crust: { targets } });
		expect(() => assertStageMatchesProject(projectDir, manifest)).not.toThrow();

		writeProject({ name: "@scope/demo", version: "1.2.4" });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"Stage is stale: .crust/ holds @scope/demo@1.2.3, but package.json is @scope/demo@1.2.4.\n  Run `crust build` before `crust publish`.",
		);

		writeProject({ name: "@scope/renamed", version: "1.2.3" });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow("Stage is stale");

		writeProject({ name: { scope: "demo" }, version: [1, 2, 3] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			'but package.json is {"scope":"demo"}@[1,2,3].',
		);

		writeProject({ version: "1.2.3" });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"but package.json is undefined@1.2.3.",
		);

		// JSON.parse reads a number too large for a double as Infinity, which JSON would print as null.
		writeFileSync(join(projectDir, "package.json"), '{ "name": "@scope/demo", "version": 1e400 }');
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"but package.json is @scope/demo@Infinity.",
		);

		rmSync(join(projectDir, "package.json"));
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			`Could not read ${join(projectDir, "package.json")} to check the staged packages against it`,
		);
	});

	it("requires crust.targets for binaries and every listed target staged", () => {
		const projectDir = join(tmpDir, "project");
		mkdirSync(projectDir);
		const writeProject = (crust?: JsonObject) =>
			writeFileSync(
				join(projectDir, "package.json"),
				JSON.stringify({ name: "@scope/demo", version: "1.2.3", crust }),
			);

		writeProject({ targets: ["bun-linux-x64", "bun-windows-x64", "bun-darwin-arm64"] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"Stage is incomplete: .crust/ holds linux-x64, darwin-arm64, but package.json crust.targets also lists bun-windows-x64.\n  Run `crust build` to stage exactly the targets in crust.targets.",
		);
		writeProject({ aot: true, targets: ["bun-linux-x64", "bun-windows-x64", "bun-darwin-arm64"] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"Run `crust build --target host` on each target host, then assemble the stages with `crust combine <stages...>`.",
		);
		writeProject({ aot: true, targets: ["bun-darwin-arm64", "bun-linux-x64"] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).not.toThrow();
		// A target staged before it left crust.targets would still be published.
		writeProject({ targets: ["bun-linux-x64"] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"Stage is stale: .crust/ holds darwin-arm64, which package.json crust.targets does not list.\n  Run `crust build` to stage exactly the targets in crust.targets.",
		);
		writeProject();
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			"A binary release ships the targets in package.json crust.targets, which is missing.\n  List your release targets in package.json crust.targets. Valid Bun targets: bun-linux-x64, bun-linux-arm64, bun-linux-x64-musl, bun-linux-arm64-musl, bun-darwin-x64, bun-darwin-arm64, bun-windows-x64, bun-windows-arm64",
		);
		const nodeManifest: DistributionManifest = {
			...manifest,
			runtime: "node",
			packages: manifest.packages.map((pkg) => ({ ...pkg, bins: {} })),
		};
		expect(() => assertStageMatchesProject(projectDir, nodeManifest)).toThrow(
			"Valid Node targets: linux-x64, linux-arm64, darwin-x64, darwin-arm64, win-x64, win-arm64",
		);
		writeProject({ targets: ["linux-x64", "darwin-arm64"] });
		expect(() => assertStageMatchesProject(projectDir, nodeManifest)).not.toThrow();
		// A runtime package has no targets to check.
		writeProject();
		expect(() =>
			assertStageMatchesProject(projectDir, {
				...nodeManifest,
				artifact: "package",
				packages: [],
			}),
		).not.toThrow();
		writeProject({ targets: ["all"] });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow('Unknown target "all"');
	});

	it("rejects a stage of another artifact than package.json crust.artifact", () => {
		const projectDir = join(tmpDir, "project");
		mkdirSync(projectDir);
		const targets = ["bun-darwin-arm64", "bun-linux-x64"];
		const packageStage: DistributionManifest = {
			...manifest,
			artifact: "package",
			packages: [],
			publishOrder: ["root"],
		};
		const writeProject = (crust: JsonObject) =>
			writeFileSync(
				join(projectDir, "package.json"),
				JSON.stringify({ name: "@scope/demo", version: "1.2.3", crust }),
			);

		// Staged with `--artifact package` before the project switched to binaries.
		writeProject({ artifact: "binary", targets });
		expect(() => assertStageMatchesProject(projectDir, packageStage)).toThrow(
			'Stage is stale: .crust/ holds a package build, but package.json crust.artifact is "binary".\n  Run `crust build`, which stages the artifact in crust.artifact.',
		);
		expect(() => assertStageMatchesProject(projectDir, manifest)).not.toThrow();

		writeProject({ artifact: "package" });
		expect(() => assertStageMatchesProject(projectDir, manifest)).toThrow(
			'holds a binary build, but package.json crust.artifact is "package".',
		);
		expect(() => assertStageMatchesProject(projectDir, packageStage)).not.toThrow();
	});

	it("holds the build lock from reading the stage to the last npm call", async () => {
		const projectDir = join(tmpDir, "project");
		writeStageFixture(join(projectDir, ".crust"), manifest);
		writeFileSync(
			join(projectDir, "package.json"),
			JSON.stringify({
				name: "@scope/demo",
				version: "1.2.3",
				crust: { targets: ["bun-linux-x64", "bun-darwin-arm64"] },
			}),
		);
		const lockDir = join(projectDir, ".crust.lock");
		const competing: Array<string> = [];
		const which = vi.spyOn(processUtils, "which").mockReturnValue("npm");
		const runProcess = vi
			.spyOn(processUtils, "runProcess")
			.mockImplementation(async (_npm, args) => {
				if (args?.[0] === "view") {
					return viewError("E404", defined(args[1], "the package spec npm view was given"));
				}
				if (args?.[0] === "config") {
					return dryRunSetting("false");
				}
				// A build that finished here would replace .crust/ between two uploads.
				await build({ cwd: projectDir, typecheck: false }).catch((error: unknown) => {
					competing.push((error instanceof Error ? error.message : "").split("\n")[0] ?? "");
				});
				return ok;
			});
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(projectDir);
		const app = new Crust("test").add(publishCommand);
		try {
			const result = await captureExecute(app, ["publish"]);
			expect(result.exitCode, result.stderr).toBe(0);
			expect(competing).toEqual(
				manifest.publishOrder.map(
					() =>
						`crust build, crust combine or crust publish is already using ${realpathSync(projectDir)}, or an interrupted command left its lock.`,
				),
			);
			expect(existsSync(lockDir)).toBe(false);

			// A lock another process holds stops the publish before npm runs, and stays.
			runProcess.mockClear();
			mkdirSync(lockDir);
			const locked = await captureExecute(app, ["publish"]);
			expect(locked.exitCode).toBe(1);
			expect(locked.stderr).toContain("is already using");
			expect(runProcess).not.toHaveBeenCalled();
			expect(existsSync(lockDir)).toBe(true);
		} finally {
			cwd.mockRestore();
			which.mockRestore();
			runProcess.mockRestore();
		}
	});

	// Root writes anywhere, and Windows ignores a directory's read-only mode.
	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"previews a publish of a project it cannot write, and refuses the upload in words",
		async () => {
			const projectDir = join(tmpDir, "project");
			writeStageFixture(join(projectDir, ".crust"), manifest);
			writeFileSync(
				join(projectDir, "package.json"),
				JSON.stringify({
					name: "@scope/demo",
					version: "1.2.3",
					crust: { targets: ["bun-linux-x64", "bun-darwin-arm64"] },
				}),
			);
			const which = vi.spyOn(processUtils, "which").mockReturnValue("npm");
			const runProcess = vi.spyOn(processUtils, "runProcess").mockResolvedValue(ok);
			const cwd = vi.spyOn(process, "cwd").mockReturnValue(projectDir);
			const app = new Crust("test").add(publishCommand);
			chmodSync(projectDir, 0o555);
			try {
				const preview = await captureExecute(app, ["publish", "--dry-run"]);
				expect(preview.exitCode, preview.stderr).toBe(0);
				expect(preview.stdout).toContain("Publish order:");

				const upload = await captureExecute(app, ["publish"]);
				expect(upload.exitCode).toBe(1);
				expect(upload.stderr).toContain(
					`crust publish needs to create .crust.lock in ${realpathSync(projectDir)} while it uploads, so no build replaces .crust/ in between, but cannot write there (EACCES).`,
				);
				expect(runProcess).not.toHaveBeenCalled();
			} finally {
				chmodSync(projectDir, 0o755);
				cwd.mockRestore();
				which.mockRestore();
				runProcess.mockRestore();
			}
		},
	);

	it("rejects a runtime package stage without the files its launchers run from", async () => {
		const nodeDir = join(tmpDir, "node");
		// A code cache launcher reads its bundle from `_<command>.js` beside it.
		const nodeManifest: DistributionManifest = {
			version: "1.2.3",
			runtime: "node",
			artifact: "package",
			root: {
				name: "@scope/node-demo",
				dir: "root",
				bins: ["node-demo"],
				beside: ["_node-demo.js"],
			},
			packages: [],
			publishOrder: ["root"],
		};
		writeStageFixture(nodeDir, nodeManifest);
		expect(() => validatePublishManifest(nodeDir, readPublishManifest(nodeDir))).not.toThrow();

		rmSync(join(nodeDir, "root", "bin", "_node-demo.js"));
		const runNpm = mockNpm();
		await expect(
			publishStagedPackages(readPublishManifest(nodeDir), { stageDir: nodeDir, runNpm }, io),
		).rejects.toThrow(
			"Staged package root is missing bin/_node-demo.js, a regular file inside the package.",
		);
		expect(runNpm).not.toHaveBeenCalled();

		expect(() =>
			validatePublishManifest(nodeDir, {
				...nodeManifest,
				root: { ...nodeManifest.root, beside: ["../package.json"] },
			}),
		).toThrow("manifest.json root.beside must name files in bin/");

		// A stage built before the list existed cannot show its launchers' files are staged.
		writeFileSync(
			join(nodeDir, "manifest.json"),
			JSON.stringify({ ...nodeManifest, root: { ...nodeManifest.root, beside: undefined } }),
		);
		await expect(
			(async () =>
				publishStagedPackages(readPublishManifest(nodeDir), { stageDir: nodeDir, runNpm }, io))(),
		).rejects.toThrow("Run `crust build` again.");
		expect(runNpm).not.toHaveBeenCalled();
	});

	it("validates a root-only Node manifest and publishes just the root", async () => {
		const nodeDir = join(tmpDir, "node");
		const nodeManifest: DistributionManifest = {
			version: "1.2.3",
			runtime: "node",
			artifact: "package",
			root: { name: "@scope/node-demo", dir: "root", bins: ["node-demo"], beside: [] },
			packages: [],
			publishOrder: ["root"],
		};
		writeStageFixture(nodeDir, nodeManifest);

		const loaded = readPublishManifest(nodeDir);
		expect(loaded).toMatchObject({ packages: [], publishOrder: ["root"] });
		expect(() => validatePublishManifest(nodeDir, loaded)).not.toThrow();

		const runNpm = mockNpm();
		await publishStagedPackages(loaded, { stageDir: nodeDir, runNpm }, io);
		expect(publishCalls(runNpm)).toEqual([join(nodeDir, "root")]);
	});

	it("rejects escaped and aliased directories before any publisher runs", async () => {
		const outside = join(tmpDir, "outside");
		const stage = join(tmpDir, "stage");
		mkdirSync(outside);
		writeFileSync(join(outside, "sentinel"), "untouched");
		for (const dir of ["../outside", outside, "escape", "root/../outside-link"]) {
			writeStageFixture(stage, manifest);
			symlinkSync(outside, join(stage, "escape"), "dir");
			symlinkSync(outside, join(stage, "outside-link"), "dir");
			const invalid = structuredClone(manifest);
			invalid.root.dir = dir;
			invalid.publishOrder[2] = dir;
			writeFileSync(
				join(outside, "package.json"),
				readFileSync(join(stage, "root", "package.json")),
			);
			const runNpm = mockNpm();
			await expect(publishStagedPackages(invalid, { stageDir: stage, runNpm }, io)).rejects.toThrow(
				/inside|outside/,
			);
			expect(runNpm).not.toHaveBeenCalled();
			expect(readFileSync(join(outside, "sentinel"), "utf8")).toBe("untouched");
			rmSync(stage, { recursive: true });
		}
		for (const alias of ["./root", "alias"]) {
			writeStageFixture(stage, manifest);
			symlinkSync(join(stage, "root"), join(stage, "alias"), "dir");
			const invalid = structuredClone(manifest);
			defined(invalid.packages[1], "a second platform package").dir = alias;
			invalid.publishOrder[1] = alias;
			const runNpm = mockNpm();
			await expect(publishStagedPackages(invalid, { stageDir: stage, runNpm }, io)).rejects.toThrow(
				/duplicate staged directories/,
			);
			expect(runNpm).not.toHaveBeenCalled();
			rmSync(stage, { recursive: true });
		}
	});

	it("rejects duplicate platform package names before any publisher runs", async () => {
		const invalid = structuredClone(manifest);
		const [first, second] = invalid.packages;
		defined(second, "a second platform package").name = defined(
			first,
			"a first platform package",
		).name;
		writeStageFixture(tmpDir, invalid);
		const runNpm = mockNpm();
		await expect(publishStagedPackages(invalid, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			/duplicate package names/,
		);
		expect(runNpm).not.toHaveBeenCalled();
	});

	it("rejects external package metadata links before any publisher runs", async () => {
		const outside = join(tmpDir, "outside.json");
		const stage = join(tmpDir, "stage");
		writeStageFixture(stage, manifest);
		const rootPath = join(stage, "root/package.json");
		const sentinel = readFileSync(rootPath, "utf8");
		writeFileSync(outside, sentinel);
		rmSync(rootPath);
		symlinkSync(outside, rootPath, "file");
		const runNpm = mockNpm();
		await expect(publishStagedPackages(manifest, { stageDir: stage, runNpm }, io)).rejects.toThrow(
			/package.json resolves outside/,
		);
		expect(runNpm).not.toHaveBeenCalled();
		expect(readFileSync(outside, "utf8")).toBe(sentinel);
	});

	it("uses canonical package paths beneath an explicitly symlinked stage root", async () => {
		const linked = join(tmpDir, "linked");
		symlinkSync(tmpDir, linked, "dir");
		const runNpm = mockNpm();
		await publishStagedPackages(manifest, { stageDir: linked, runNpm }, io);
		expect(publishCalls(runNpm)).toEqual(manifest.publishOrder.map((dir) => join(tmpDir, dir)));
		// The existence check runs in the same canonical directory so .npmrc resolution matches.
		expect(runNpm.mock.calls[0]).toEqual([
			join(tmpDir, "linux-x64"),
			["view", "@scope/demo-linux-x64@1.2.3", "version", "--json"],
		]);
	});

	it("narrows persisted manifest and package fields before publishing", async () => {
		const invalidManifests = [
			null,
			[],
			{},
			{ ...manifest, version: 42 },
			{ ...manifest, root: { ...manifest.root, name: 42 } },
			{ ...manifest, root: { ...manifest.root, bins: [42] } },
			{ ...manifest, packages: [null] },
			{ ...manifest, publishOrder: "root" },
			{ ...manifest, packages: [{ ...manifest.packages[0], bins: [] }] },
			// Build stages platform packages exactly for binaries; either mismatch skips release checks.
			{ ...manifest, artifact: "package" },
			{ ...manifest, packages: [], publishOrder: ["root"] },
		];
		for (const invalid of invalidManifests) {
			writeFileSync(join(tmpDir, "manifest.json"), JSON.stringify(invalid));
			const runNpm = mockNpm();
			await expect(
				(async () =>
					publishStagedPackages(readPublishManifest(tmpDir), { stageDir: tmpDir, runNpm }, io))(),
			).rejects.toThrow(/manifest.json/);
			expect(runNpm).not.toHaveBeenCalled();
		}
		const rootPath = join(tmpDir, "root", "package.json");
		const root = JSON.parse(readFileSync(rootPath, "utf8"));
		for (const invalid of [
			null,
			{ ...root, name: 42 },
			{ ...root, version: {} },
			{ ...root, version: " " },
			{ ...root, bin: [] },
			{ ...root, optionalDependencies: [] },
			{ ...root, publishConfig: [] },
			{ ...root, publishConfig: { registry: 42 } },
			{ ...root, publishConfig: { "@scope:registry": " " } },
		]) {
			writeFileSync(rootPath, JSON.stringify(invalid));
			const runNpm = mockNpm();
			await expect(
				publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io),
			).rejects.toThrow(/package|field/);
			expect(runNpm).not.toHaveBeenCalled();
		}
	});

	it("rejects a packages list with a hole, which no JSON file holds", () => {
		const sparse: DistributionManifest = { ...manifest, packages: [...manifest.packages] };
		sparse.packages.length += 1;
		expect(() => validatePublishManifest(tmpDir, sparse)).toThrow(/Invalid manifest.json/);
	});

	it("rejects malformed publish order", async () => {
		const invalid: DistributionManifest = {
			...manifest,
			publishOrder: ["root", "linux-x64", "darwin-arm64"],
		};

		expect(() => validatePublishManifest(tmpDir, invalid)).toThrow(/root package last/);
		// Validation always runs before any npm publish is spawned.
		const runNpm = mockNpm();
		await expect(publishStagedPackages(invalid, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			/root package last/,
		);
		expect(runNpm).not.toHaveBeenCalled();
	});

	it("rejects staged libc metadata that disagrees with the manifest", () => {
		const stagedPath = join(tmpDir, "linux-x64", "package.json");
		const staged = JSON.parse(readFileSync(stagedPath, "utf8"));
		writeFileSync(stagedPath, JSON.stringify({ ...staged, libc: ["musl"] }));
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(/libc metadata/);

		const { libc: _dropped, ...withoutLibc } = staged;
		writeFileSync(stagedPath, JSON.stringify(withoutLibc));
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(/libc metadata/);
	});

	it("checks every command's bin in the root and each platform package", () => {
		const rootPath = join(tmpDir, "root", "package.json");
		const root = JSON.parse(readFileSync(rootPath, "utf8"));
		writeFileSync(rootPath, JSON.stringify({ ...root, bin: { demo: "bin/demo.js" } }));
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(
			"Root staged package is missing correct bin metadata for demo-admin.",
		);
		writeFileSync(rootPath, JSON.stringify(root));

		const stagedPath = join(tmpDir, "darwin-arm64", "package.json");
		const staged = JSON.parse(readFileSync(stagedPath, "utf8"));
		// Only the root package provides the commands: a platform package with a `bin` of the same
		// name makes npm 10 drop the root's command.
		writeFileSync(stagedPath, JSON.stringify({ ...staged, bin: { demo: "bin/demo" } }));
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(
			"Staged package darwin-arm64 must not declare bin: the root package provides the commands.",
		);
		writeFileSync(stagedPath, JSON.stringify(staged));

		// A manifest entry that forgot a command, and a manifest without commands.
		const partial: DistributionManifest = {
			...manifest,
			packages: manifest.packages.map((pkg) =>
				pkg.dir === "linux-x64"
					? { ...pkg, bins: { demo: defined(pkg.bins.demo, "the demo binary of linux-x64") } }
					: pkg,
			),
		};
		expect(() => validatePublishManifest(tmpDir, partial)).toThrow(
			"Staged package linux-x64 is missing correct bin metadata for demo-admin.",
		);
		expect(() =>
			validatePublishManifest(tmpDir, { ...manifest, root: { ...manifest.root, bins: [] } }),
		).toThrow("root.bins must list at least one command");
	});

	it("rejects incomplete or repeated root commands before publishing", async () => {
		const partial = structuredClone(manifest);
		partial.root.bins = ["demo"];
		for (const pkg of partial.packages) {
			delete pkg.bins["demo-admin"];
		}
		const runNpm = mockNpm();
		await expect(publishStagedPackages(partial, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			/command/,
		);
		expect(runNpm).not.toHaveBeenCalled();

		const repeated = structuredClone(manifest);
		repeated.root.bins.push("demo");
		expect(() => validatePublishManifest(tmpDir, repeated)).toThrow(/unique/);
	});

	it("rejects extra commands in a platform package's manifest entry", () => {
		const extra = structuredClone(manifest);
		defined(extra.packages[0], "a first platform package").bins.extra = "bin/extra";
		expect(() => validatePublishManifest(tmpDir, extra)).toThrow(/command/);
	});

	it("rejects a stage without each command's file before contacting npm", async () => {
		const missing = [
			join("root", "bin", "demo-admin.js"),
			join("linux-x64", "bin", "demo-bun-linux-x64"),
			join("darwin-arm64", "bin", "demo-admin-bun-darwin-arm64"),
		];
		for (const file of missing) {
			writeStageFixture(tmpDir, manifest);
			rmSync(join(tmpDir, file));
			const runNpm = mockNpm();
			await expect(
				publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io),
			).rejects.toThrow(/is missing bin\//);
			expect(runNpm).not.toHaveBeenCalled();
		}

		// A link is packed as a link, not as the file it names.
		writeStageFixture(tmpDir, manifest);
		const linked = join(tmpDir, "linux-x64", "bin", "demo-bun-linux-x64");
		rmSync(linked);
		symlinkSync(join(tmpDir, "darwin-arm64", "bin", "demo-bun-darwin-arm64"), linked, "file");
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(
			"Staged package linux-x64 is missing bin/demo-bun-linux-x64, a regular file inside the package.",
		);

		// npm packs no file behind a linked `files` entry, so a linked bin/ ships no binary.
		rmSync(tmpDir, { recursive: true });
		writeStageFixture(tmpDir, manifest);
		const binDir = join(tmpDir, "linux-x64", "bin");
		renameSync(binDir, join(tmpDir, "linux-x64", "payload"));
		symlinkSync("payload", binDir, "dir");
		const runNpm = mockNpm();
		await expect(publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			"Staged package linux-x64 is missing bin/demo-bun-linux-x64, a regular file inside the package.",
		);
		expect(runNpm).not.toHaveBeenCalled();

		// Another file than the one the launcher starts.
		writeStageFixture(tmpDir, manifest);
		const renamed = structuredClone(manifest);
		defined(renamed.packages[0], "a first platform package").bins.demo =
			"bin/demo-admin-bun-linux-x64";
		expect(() => validatePublishManifest(tmpDir, renamed)).toThrow(
			"Staged package linux-x64 is missing correct bin metadata for demo.",
		);
	});

	it("rejects missing staged directories", () => {
		rmSync(join(tmpDir, "linux-x64"), { recursive: true, force: true });
		expect(() => validatePublishManifest(tmpDir, manifest)).toThrow(
			/Missing staged package directory/,
		);
	});

	/** A dry run of the publish; returns the double that received its stderr lines. */
	const dryRunStderr = async () => {
		const stderr = vi.fn((_text: string) => {});
		await publishStagedPackages(
			manifest,
			{ stageDir: tmpDir, dryRun: true, runNpm: mockNpm() },
			{ stdout: () => {}, stderr },
		);
		return stderr;
	};

	it.skipIf(process.platform === "win32")(
		"publishes Unix binaries from a Unix host without a warning",
		async () => {
			expect(await dryRunStderr()).not.toHaveBeenCalled();
		},
	);

	it("warns when Unix binaries are published from Windows, which records no execute permission", async () => {
		const platform = vi.spyOn(process, "platform", "get").mockReturnValue("win32");
		try {
			const stderr = await dryRunStderr();
			expect(stderr).toHaveBeenCalledWith(
				expect.stringContaining("carry no execute permission: linux-x64, darwin-arm64"),
			);
		} finally {
			platform.mockRestore();
		}
	});

	it("supports dry-run without spawning npm at all", async () => {
		const runNpm = mockNpm();
		await publishStagedPackages(manifest, { stageDir: tmpDir, dryRun: true, runNpm }, io);
		expect(runNpm).not.toHaveBeenCalled();
	});

	it.each([true, false])("selects npm stdio when stdin.isTTY is %s", async (isTTY) => {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
		const npm = join(tmpDir, "npm");
		const which = vi.spyOn(processUtils, "which").mockReturnValue(npm);
		const runProcess = vi.spyOn(processUtils, "runProcess").mockImplementation(async (_npm, args) =>
			args?.[0] === "view"
				? viewError("E404", defined(args[1], "the package spec npm view was given"))
				: args?.[0] === "config"
					? dryRunSetting("false")
					: {
							exitCode: 0,
							stdout: isTTY ? "" : "registry stdout\n",
							stderr: isTTY ? "" : "registry stderr\r\n",
						},
		);
		const stdout = vi.fn((_text: string) => {});
		const stderr = vi.fn((_text: string) => {});
		try {
			Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: isTTY });
			await publishStagedPackages(
				manifest,
				{ stageDir: tmpDir, tag: "bootstrap" },
				{ stdout, stderr },
			);
			// `unknown`, because Vitest types its matchers `any`, which would make each expected call `any[]`.
			const viewArgs: unknown = expect.arrayContaining(["view"]);
			// The lookup always collects (its stdout is parsed). Only publish keeps the terminal, and
			// its stdout goes to stderr: stdout is the command's, and under --json holds only JSON.
			expect(runProcess.mock.calls.filter(([, args]) => args?.[0] === "view")).toEqual(
				manifest.publishOrder.map((dir) => [npm, viewArgs, { cwd: join(tmpDir, dir) }]),
			);
			expect(runProcess.mock.calls.filter(([, args]) => args?.[0] === "publish")).toEqual(
				manifest.publishOrder.map((dir) => [
					npm,
					["publish", "--tag", "bootstrap"],
					{ cwd: join(tmpDir, dir), stdio: isTTY ? "stderr" : "collect" },
				]),
			);
			// Collected output is relayed once per package; with the terminal, npm printed it itself.
			// npm's own lines only: on Windows the publish also warns about the Unix targets.
			const relayed = isTTY ? [] : manifest.publishOrder.map(() => ["registry stdout"]);
			expect(stdout.mock.calls.filter(([line]) => line === "registry stdout")).toEqual(relayed);
			expect(stderr.mock.calls.filter(([line]) => line === "registry stderr")).toHaveLength(
				relayed.length,
			);
		} finally {
			which.mockRestore();
			runProcess.mockRestore();
			if (descriptor) {
				Object.defineProperty(process.stdin, "isTTY", descriptor);
			} else {
				Reflect.deleteProperty(process.stdin, "isTTY");
			}
		}
	});

	it("skips versions the registry already has and publishes the rest in order", async () => {
		const lines: Array<string> = [];
		const runNpm = mockNpm({
			view: (spec) =>
				spec.startsWith("@scope/demo-linux-x64@") ? viewExists(spec) : viewError("E404", spec),
		});
		await publishStagedPackages(
			manifest,
			{ stageDir: tmpDir, runNpm },
			{ stdout: (text) => lines.push(text), stderr: () => {} },
		);
		expect(publishCalls(runNpm)).toEqual([join(tmpDir, "darwin-arm64"), join(tmpDir, "root")]);
		expect(lines.join("\n")).toMatch(/linux-x64: .*skip: 1\.2\.3 already published/);
		expect(lines.join("\n")).toMatch(
			/Published .*2.* staged package\(s\), skipped .*1.* already published/,
		);
	});

	it("is a no-op when every staged version is already published", async () => {
		const lines: Array<string> = [];
		const runNpm = mockNpm({ view: viewExists });
		await publishStagedPackages(
			manifest,
			{ stageDir: tmpDir, runNpm },
			{ stdout: (text) => lines.push(text), stderr: () => {} },
		);
		expect(publishCalls(runNpm)).toEqual([]);
		expect(lines.join("\n")).toMatch(
			/All .*3.* staged package\(s\) are already published as 1\.2\.3/,
		);
	});

	it.each([
		["E401", (spec: string) => viewError("E401", spec)],
		["FETCH_ERROR", (spec: string) => viewError("FETCH_ERROR", spec)],
		["garbage", () => ({ exitCode: 1, stdout: "not json\n", stderr: "" })],
		["empty success", () => ok],
		[
			"rejected spawn",
			() => {
				throw new Error("spawn npm EAGAIN");
			},
		],
		[
			"non-string error fields",
			() => ({
				exitCode: 1,
				stdout: '{ "error": { "code": 1e400, "summary": { "reason": "down" } } }\n',
				stderr: "",
			}),
		],
	])("aborts before any publish when the lookup is inconclusive (%s)", async (label, view) => {
		const runNpm = mockNpm({ view });
		await expect(publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			label.startsWith("E") || label === "FETCH_ERROR"
				? new RegExp(label)
				: label === "non-string error fields"
					? 'Infinity: {"reason":"down"}\n  Nothing was published.'
					: /Could not check.*\n.*Nothing was published/,
		);
		expect(publishCalls(runNpm)).toEqual([]);
	});

	it("treats npm's normalized version as published when the staged version has build metadata", async () => {
		const built = structuredClone(manifest);
		built.version = "v1.2.3+build.7";
		writeStageFixture(tmpDir, built);
		// npm strips build metadata on publish, so the registry (and `npm view`) answer `"1.2.3"`.
		const runNpm = mockNpm({ view: () => viewExists("x@1.2.3") });
		await publishStagedPackages(built, { stageDir: tmpDir, runNpm }, io);
		expect(defined(runNpm.mock.calls[0], "a first npm call")[1][1]).toBe(
			"@scope/demo-linux-x64@v1.2.3+build.7",
		);
		expect(publishCalls(runNpm)).toEqual([]);
	});

	it.each([
		// The scoped key goes through as its own flag: only `--@scope:registry` beats an
		// `.npmrc` `@scope:registry=`, which is what npm publish's publishConfig overlay does.
		[
			"scoped publishConfig",
			{ "@scope:registry": "https://scoped", registry: "https://pc" },
			"https://cli",
			["--@scope:registry=https://scoped", "--registry", "https://cli"],
		],
		["publishConfig.registry", { registry: "https://pc" }, undefined, ["--registry=https://pc"]],
		// pickRegistry falls back to the configured `scope` when the package has none.
		[
			"scope fallback",
			{ scope: "@internal", "@internal:registry": "https://internal" },
			undefined,
			["--scope=@internal", "--@internal:registry=https://internal"],
		],
		["none", { access: "public" }, undefined, []],
	])(
		"resolves the lookup registry like npm publish: %s",
		async (_label, publishConfig, cli, expected) => {
			for (const dir of manifest.publishOrder) {
				const path = join(tmpDir, dir, "package.json");
				writeFileSync(
					path,
					JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), publishConfig }),
				);
			}
			const runNpm = mockNpm();
			await publishStagedPackages(manifest, { stageDir: tmpDir, runNpm, registry: cli }, io);
			const [, viewArgs] = defined(runNpm.mock.calls[0], "a first npm call");
			expect(viewArgs.slice(4)).toEqual(expected);
			// npm publish reads publishConfig itself; only the CLI override is forwarded.
			const [, publishArgs] = defined(
				runNpm.mock.calls.find(([, args]) => args[0] === "publish"),
				"an npm publish call",
			);
			expect(publishArgs).toEqual(cli ? ["publish", "--registry", cli] : ["publish"]);
		},
	);

	// npm reads the setting as a boolean the way nopt does: a number is on unless zero, and any
	// word but "false", "null" and "undefined" is on.
	it.each(["true", "1", "yes"])(
		"refuses before any upload when npm's dry-run setting is %j, which uploads nothing",
		async (value) => {
			const runNpm = mockNpm({ config: () => dryRunSetting(value) });
			await expect(
				publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io),
			).rejects.toThrow(
				`npm's dry-run setting is ${value} for linux-x64, so npm publish would upload nothing.\n  Unset npm_config_dry_run, or dry-run in an .npmrc, to publish, or run \`crust publish --dry-run\` to preview.\n  Nothing was published.`,
			);
			expect(publishCalls(runNpm)).toEqual([]);
		},
	);

	// Each upload runs in its own directory, whose .npmrc npm reads for that upload alone.
	it("reads the setting once for the directories without an .npmrc, and in each that has one", async () => {
		writeFileSync(join(tmpDir, "root", ".npmrc"), "dry-run=true\n");
		const runNpm = mockNpm({
			config: (dir) => dryRunSetting(dir === join(tmpDir, "root") ? "true" : "false"),
		});
		await expect(publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			"npm's dry-run setting is true for root, so npm publish would upload nothing.",
		);
		expect(publishCalls(runNpm)).toEqual([]);
		expect(runNpm.mock.calls.filter(([, args]) => args[0] === "config")).toEqual(
			["linux-x64", "root"].map((dir) => [join(tmpDir, dir), ["config", "get", "dry-run"]]),
		);
	});

	it.each(["false", "0", "null", "undefined", ""])(
		"publishes when npm's dry-run setting is %j, which npm reads as off",
		async (value) => {
			const runNpm = mockNpm({ config: () => dryRunSetting(value) });
			await publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io);
			expect(publishCalls(runNpm)).toEqual(manifest.publishOrder.map((dir) => join(tmpDir, dir)));
		},
	);

	it("refuses before any upload when npm cannot report its dry-run setting", async () => {
		const runNpm = mockNpm({
			config: () => ({ exitCode: 1, stdout: "", stderr: "npm error config broken\n" }),
		});
		await expect(publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			"Could not read npm's dry-run setting for linux-x64 (npm config get exited 1): npm error config broken\n  Nothing was published.",
		);
		expect(publishCalls(runNpm)).toEqual([]);
	});

	it("wraps a rejected publish in the same recovery summary", async () => {
		const runNpm = mockNpm({
			publish: (dir) => {
				if (dir.endsWith("darwin-arm64")) {
					throw new Error("spawn npm EAGAIN");
				}
				return ok;
			},
		});
		await expect(publishStagedPackages(manifest, { stageDir: tmpDir, runNpm }, io)).rejects.toThrow(
			/darwin-arm64.*before npm exited: spawn npm EAGAIN\n.*published: linux-x64\n.*skipped.*\n.*not attempted: root\n.*rerun `crust publish`/,
		);
		expect(publishCalls(runNpm)).toEqual([join(tmpDir, "linux-x64"), join(tmpDir, "darwin-arm64")]);
	});

	it("stops at a failed publish and says what to rerun", async () => {
		const failing = mockNpm({
			publish: (dir) =>
				dir.endsWith("darwin-arm64") ? { exitCode: 1, stdout: "", stderr: "" } : ok,
		});
		await expect(
			publishStagedPackages(manifest, { stageDir: tmpDir, runNpm: failing }, io),
		).rejects.toThrow(
			/published: linux-x64\n.*skipped \(already published\): none\n.*not attempted: root\n.*rerun `crust publish`/,
		);
		expect(publishCalls(failing)).toEqual([
			join(tmpDir, "linux-x64"),
			join(tmpDir, "darwin-arm64"),
		]);
	});
});
