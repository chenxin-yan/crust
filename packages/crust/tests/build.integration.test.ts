import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseJsonText } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { Crust } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { buildCommand } from "../src/commands/build.ts";
import { readPublishManifest } from "../src/publish.ts";
import { BUN_TARGETS } from "../src/targets.ts";
import type { BunTarget } from "../src/targets.ts";
import { reapBoundedProcesses, runBoundedProcess } from "./bounded-process.ts";
import { defined, hostTarget, readJsonObject, requireHostTarget, requireTool } from "./helpers.ts";

/** Staged platform binary for a Bun target: `.crust/<alias>/bin/<command>-<target>`. */
function stagedBunBinary(projectDir: string, command: string, target: BunTarget): string {
	const info = BUN_TARGETS.info[target];
	return join(
		projectDir,
		".crust",
		info.alias,
		"bin",
		`${command}-${target}${info.os === "win32" ? ".exe" : ""}`,
	);
}

function writePackageJson(projectDir: string, pkg: JsonValue): void {
	writeFileSync(join(projectDir, "package.json"), JSON.stringify(pkg));
}

// Runs after each describe's own afterEach and before its afterAll fixture removal.
afterEach(reapBoundedProcesses);

describe("crust build integration — staged targets", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-build-integration-"));
	const corePath = fileURLToPath(import.meta.resolve("crustjs"));
	const basePackageJson = {
		name: "test-build-cli",
		version: "0.1.0",
		crust: { artifact: "binary" },
	};

	beforeAll(() => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });

		// Create a trivial CLI entry file
		writeFileSync(
			join(tmpDir, "src", "cli.ts"),
			`#!/usr/bin/env bun
console.log("hello from crust build test");
`,
		);
		writePackageJson(tmpDir, basePackageJson);
	});

	afterEach(async () => {
		await reapBoundedProcesses();
		vi.restoreAllMocks();
		writePackageJson(tmpDir, basePackageJson);
	});

	afterAll(() => {
		rmSync(tmpDir, { recursive: true, force: true });
	});

	it("stages a standalone executable for a single explicit target", async () => {
		vi.spyOn(process, "cwd").mockReturnValue(tmpDir);

		const { stdout, exitCode } = await captureExecute(new Crust("test").add(buildCommand), [
			"build",
			"--no-validate",
			"--no-typecheck",
			"--target",
			"bun-darwin-arm64",
		]);

		expect(exitCode).toBe(0);
		expect(existsSync(stagedBunBinary(tmpDir, "test-build-cli", "bun-darwin-arm64"))).toBe(true);
		expect(readdirSync(join(tmpDir, ".crust")).toSorted()).toEqual([
			"darwin-arm64",
			"manifest.json",
			"root",
		]);
		expect(stdout).toContain("✓ Compile");
		expect(stdout).toContain("Staged");
	});

	/** An entry for the command `name`, whose build hook writes a skill and a man page of that name. */
	const hookEntry = (name: string) =>
		`import { Crust, execute, defineExtension } from ${JSON.stringify(corePath)};
const hook = defineExtension("hook").build(() => [
  { path: "skills/${name}/SKILL.md", content: "${name}" },
  { path: "man/${name}.1", content: "${name}" },
]);
await execute(new Crust("${name}").extend(hook).action(({ stdout }) => {
  if (typeof __CRUST_ENTRY__ !== "undefined") throw Error("Unexpected package entry in a standalone binary");
  stdout("running ${name}");
}));
`;

	it.skipIf(hostTarget() === null || which("node") === null)(
		"builds two bin entries into their own launchers and binaries with merged artifacts",
		async () => {
			const host = requireHostTarget();
			const projectDir = join(tmpDir, "two-entries");
			mkdirSync(join(projectDir, "src"), { recursive: true });
			// Names differ from the package name and the source filenames. Each entry's
			// `skills/` and `man/` directories merge into the shared artifact tree.
			writeFileSync(join(projectDir, "src", "first.ts"), hookEntry("greet"));
			writeFileSync(join(projectDir, "src", "second.ts"), hookEntry("admin-tool"));
			writePackageJson(projectDir, {
				name: "@scope/suite",
				version: "0.1.0",
				bin: { greet: "src/first.ts", "admin-tool": "./src/second.ts" },
				crust: { artifact: "binary" },
			});
			vi.spyOn(process, "cwd").mockReturnValue(projectDir);

			const { exitCode, stderr, stdout } = await captureExecute(
				new Crust("test").add(buildCommand),
				["build", "--no-typecheck"],
			);
			expect(exitCode, stderr).toBe(0);
			expect(stdout).toContain("✓ Snapshot     greet");
			expect(stdout).toContain("✓ Snapshot     admin-tool");
			expect(stdout).toContain(
				"Generated · greet\n─ hook  2 files\n\nGenerated · admin-tool\n─ hook  2 files",
			);

			const alias = BUN_TARGETS.info[host].alias;
			expect(readdirSync(join(projectDir, ".crust", "root", "bin")).toSorted()).toEqual([
				"admin-tool.js",
				"greet.js",
			]);
			expect(readdirSync(join(projectDir, ".crust", "artifacts", "skills")).toSorted()).toEqual([
				"admin-tool",
				"greet",
			]);
			expect(readdirSync(join(projectDir, ".crust", "artifacts", "man")).toSorted()).toEqual([
				"admin-tool.1",
				"greet.1",
			]);
			expect(readJsonObject(join(projectDir, ".crust", "root", "package.json"))).toMatchObject({
				bin: { greet: "bin/greet.js", "admin-tool": "bin/admin-tool.js" },
				files: ["bin", "man", "skills"],
				man: ["./man/admin-tool.1", "./man/greet.1"],
			});
			// The platform package provides no command of its own; the manifest says where its binaries are.
			expect(readJsonObject(join(projectDir, ".crust", alias, "package.json"))).not.toHaveProperty(
				"bin",
			);
			const staged = readPublishManifest(join(projectDir, ".crust"));
			expect(defined(staged.packages[0], "a staged platform package").bins).toEqual({
				greet: `bin/greet-${host}${host.includes("windows") ? ".exe" : ""}`,
				"admin-tool": `bin/admin-tool-${host}${host.includes("windows") ? ".exe" : ""}`,
			});
			expect(staged.root.bins).toEqual(["greet", "admin-tool"]);

			for (const command of ["greet", "admin-tool"]) {
				const binary = await runBoundedProcess(stagedBunBinary(projectDir, command, host), [], {
					cwd: projectDir,
					timeout: 50_000,
				});
				expect(binary.exitCode, binary.stderr).toBe(0);
				expect(binary.stdout.trim()).toBe(`running ${command}`);
				const launcher = await runBoundedProcess(
					requireTool("node"),
					[join(projectDir, ".crust", "root", "bin", `${command}.js`)],
					{ cwd: projectDir, timeout: 50_000 },
				);
				expect(launcher.exitCode, launcher.stderr).toBe(0);
				expect(launcher.stdout.trim()).toBe(`running ${command}`);
				expect(existsSync(join(projectDir, ".crust", alias, "bin", "skills", command))).toBe(true);
			}
		},
		60_000,
	);

	it.skipIf(hostTarget() === null)(
		"fails on a definition error the CLI raises from source",
		async () => {
			vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
			writeFileSync(
				join(tmpDir, "src", "collision-cli.ts"),
				`import { Crust, execute } from ${JSON.stringify(corePath)};
await execute(new Crust("collision-cli")
  .flags({ out: { type: "string", short: "o" }, open: { type: "boolean", short: "o" } })
  .action(() => {}));
`,
			);
			writePackageJson(tmpDir, {
				...basePackageJson,
				bin: { "collision-cli": "src/collision-cli.ts" },
			});

			const { exitCode, stderr } = await captureExecute(new Crust("test").add(buildCommand), [
				"build",
				"--no-typecheck",
			]);

			expect(exitCode).not.toBe(0);
			expect(stderr).toContain(
				'Flag "open" collides with existing flag "out" on command "collision-cli"',
			);
		},
	);

	it.skipIf(hostTarget() === null)(
		"the staged CLI gives exported values precedence over --env-file without preloading .env",
		async ({ onTestFinished }) => {
			const host = requireHostTarget();
			const dotenv = join(tmpDir, ".env");
			writeFileSync(dotenv, "PUBLIC_MESSAGE=implicit\nPUBLIC_IMPLICIT=implicit\n");
			onTestFinished(() => rmSync(dotenv, { force: true }));
			writeFileSync(
				join(tmpDir, "src", "env-cli.ts"),
				`#!/usr/bin/env bun
import { Crust, execute } from ${JSON.stringify(corePath)};
if (process.env.CRUST_INTERNAL_SNAPSHOT_PATH && (
  !process.env.REQUIRED_BUILD_VAR || process.env.PUBLIC_MESSAGE !== "hello-from-build" ||
  process.env.PUBLIC_PARENT !== "exported" || process.env.PUBLIC_IMPLICIT !== undefined
)) {
  throw new Error("Unexpected snapshot environment");
}
const app = new Crust("env-cli").action(() => console.log(JSON.stringify({
  publicValue: process.env.PUBLIC_MESSAGE,
  parent: process.env.PUBLIC_PARENT,
  implicit: process.env.PUBLIC_IMPLICIT ?? null,
  secretValue: process.env.SECRET_TOKEN ?? null,
})));
await execute(app);
`,
			);
			writeFileSync(
				join(tmpDir, ".env.build"),
				[
					"REQUIRED_BUILD_VAR=1",
					"PUBLIC_PARENT=file",
					"PUBLIC_MESSAGE=hello-from-build",
					"SECRET_TOKEN=super-secret",
				].join("\n"),
			);
			writePackageJson(tmpDir, { ...basePackageJson, bin: { "env-cli": "src/env-cli.ts" } });

			const env = {
				...process.env,
				// Bun skips .env.local under the test runner's NODE_ENV=test.
				NODE_ENV: "production",
				PUBLIC_PARENT: "exported",
				PUBLIC_IMPLICIT: undefined,
				PUBLIC_MESSAGE: undefined,
			};
			const compile = () =>
				runBoundedProcess(
					process.execPath,
					[
						join(import.meta.dirname, "../.crust/root/bin/crust.js"),
						"build",
						"--no-typecheck",
						"--env-file",
						".env.build",
					],
					{ cwd: tmpDir, env, timeout: 15_000 },
				);
			const built = await compile();
			expect(built.exitCode, built.stderr).toBe(0);
			// Don't let runtime dotenv loading hide what was embedded.
			rmSync(dotenv);

			const outPath = stagedBunBinary(tmpDir, "env-cli", host);
			expect(existsSync(outPath)).toBe(true);

			const { exitCode, stdout } = await runBoundedProcess(outPath, [], {
				cwd: tmpDir,
				env: {},
				timeout: 4000,
			});

			expect(exitCode).toBe(0);
			expect(JSON.parse(stdout.trim())).toEqual({
				publicValue: "hello-from-build",
				parent: "exported",
				implicit: null,
				secretValue: null,
			});

			// The Node code-cache build uses Bun.build, not the CLI bundler.
			const local = join(tmpDir, ".env.local");
			writeFileSync(local, "PUBLIC_IMPLICIT=local-only\n");
			onTestFinished(() => rmSync(local, { force: true }));
			writePackageJson(tmpDir, {
				...basePackageJson,
				crust: { runtime: "node", artifact: "package" },
				bin: { "env-cli": "src/env-cli.ts" },
			});
			const cached = await compile();
			expect(cached.exitCode, cached.stderr).toBe(0);
			expect(cached.stdout).toContain("code cache on");
			const node = await runBoundedProcess(
				process.execPath,
				[join(tmpDir, ".crust/root/bin/env-cli.js")],
				{
					cwd: tmpDir,
					env: { PUBLIC_IMPLICIT: "runtime" },
					timeout: 4000,
				},
			);
			expect(node.exitCode, node.stderr).toBe(0);
			expect(JSON.parse(node.stdout)).toEqual({
				publicValue: "hello-from-build",
				parent: "exported",
				implicit: "runtime",
				secretValue: null,
			});
		},
	);

	it("gives the Command Snapshot and the bundle the same define constants", async () => {
		vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
		writeFileSync(
			join(tmpDir, "src", "release-cli.ts"),
			`import { Crust, execute, defineExtension } from ${JSON.stringify(corePath)};
const release = process.env.APP_RELEASE ?? "dev";
const channel = process.env.APP_CHANNEL ?? "dev";
const record = defineExtension("record").build(({ snapshot }) => [
  { path: "release.json", content: JSON.stringify({ version: snapshot.meta.version, channel }) },
]);
await execute(new Crust("release-cli", { version: release })
  .extend(record)
  .action(() => console.log(JSON.stringify({ version: release, channel, entry: typeof __CRUST_ENTRY__ === "string" ? __CRUST_ENTRY__ : null }))));
`,
		);
		writePackageJson(tmpDir, {
			...basePackageJson,
			bin: { "release-cli": "src/release-cli.ts" },
			crust: {
				artifact: "package",
				define: {
					"process.env.APP_RELEASE": "from-package-json",
					"process.env.APP_CHANNEL": "stable",
				},
			},
		});
		const build = async (...argv: Array<string>) => {
			const { exitCode, stderr } = await captureExecute(new Crust("test").add(buildCommand), [
				"build",
				"--no-typecheck",
				...argv,
			]);
			expect(exitCode, stderr).toBe(0);
			// A run-time variable of the same name cannot change a constant.
			const run = await runBoundedProcess(
				requireTool("bun"),
				[join(tmpDir, ".crust", "root", "bin", "release-cli.js")],
				{ cwd: tmpDir, env: { APP_RELEASE: "run-time", APP_CHANNEL: "run-time" }, timeout: 10_000 },
			);
			expect(run.exitCode, run.stderr).toBe(0);
			return parseJsonText(run.stdout.trim());
		};

		// The command line wins per key, its value everything after the first "="; the build
		// hook saw the same constants as the bundle.
		const bundled = await build("--define", "process.env.APP_RELEASE=1.2.3+sha=abc");
		const constants = { version: "1.2.3+sha=abc", channel: "stable" };
		expect(bundled).toEqual({ ...constants, entry: "release-cli" });
		expect(readJsonObject(join(tmpDir, ".crust", "artifacts", "release.json"))).toEqual(constants);

		// Without the snapshot the constants still reach the bundle.
		expect(await build("--no-validate", "--define", "process.env.APP_RELEASE=2.0.0")).toEqual({
			version: "2.0.0",
			channel: "stable",
			entry: null,
		});
	}, 60_000);

	// The launcher finds the bundle beside it with its own `import.meta.dirname`.
	it.skipIf(which("node") === null)(
		"keeps define constants out of the launcher crust generates",
		async () => {
			vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
			writeFileSync(
				join(tmpDir, "src", "dir-cli.ts"),
				`import { Crust, execute } from ${JSON.stringify(corePath)};
await execute(new Crust("dir-cli").action(() => console.log(import.meta.dirname)));
`,
			);
			writePackageJson(tmpDir, {
				...basePackageJson,
				bin: { "dir-cli": "src/dir-cli.ts" },
				crust: {
					runtime: "node",
					artifact: "package",
					define: { "import.meta.dirname": "/app/assets" },
				},
			});
			const built = await captureExecute(new Crust("test").add(buildCommand), [
				"build",
				"--no-typecheck",
			]);
			expect(built.exitCode, built.stderr).toBe(0);
			expect(built.stdout).toContain("· code cache on");
			const run = await runBoundedProcess(
				requireTool("node"),
				[join(tmpDir, ".crust", "root", "bin", "dir-cli.js")],
				{ cwd: tmpDir, env: {}, timeout: 10_000 },
			);
			expect(run.stderr).toBe("");
			expect(run.stdout).toBe("/app/assets\n");
		},
		60_000,
	);
});

describe.skipIf(hostTarget() === null)("crust build integration — crust.bunPlugins", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-build-plugin-"));
	const corePath = fileURLToPath(import.meta.resolve("crustjs"));
	const packageJson = {
		name: "marker-cli",
		version: "0.1.0",
		bin: "src/marker-cli.ts",
		crust: { artifact: "binary", bunPlugins: ["./plugins/marker.ts"] },
	};

	beforeAll(() => {
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		mkdirSync(join(tmpDir, "plugins"), { recursive: true });
		writeFileSync(
			join(tmpDir, "plugins", "marker.ts"),
			`import type { BunPlugin } from "bun";
const marker: BunPlugin = {
  name: "marker",
  setup(build) {
    build.onLoad({ filter: /marker-cli\\.ts$/ }, async (args) => ({
      contents: (await Bun.file(args.path).text()).replace("__MARKER__", "transformed-by-plugin"),
      loader: "ts",
    }));
  },
};
export default marker;
`,
		);
		writeFileSync(
			join(tmpDir, "src", "marker-cli.ts"),
			`import { Crust, execute } from ${JSON.stringify(corePath)};
await execute(new Crust("marker-cli").action(() => console.log(JSON.stringify({
  marker: "__MARKER__",
  publicValue: process.env.PUBLIC_MESSAGE,
  secretValue: process.env.SECRET_TOKEN ?? null,
  crustBuild: typeof __CRUST_BUILT__ !== "undefined",
}))));
`,
		);
		writeFileSync(
			join(tmpDir, ".env.build"),
			"PUBLIC_MESSAGE=hello-from-build\nSECRET_TOKEN=super-secret\n",
		);
		writePackageJson(tmpDir, packageJson);
		vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
	});

	afterAll(() => {
		vi.restoreAllMocks();
		rmSync(tmpDir, { recursive: true, force: true });
	});

	it("compiles through the plugin with the same env-file and PUBLIC_ semantics", async () => {
		writePackageJson(tmpDir, packageJson);
		const { exitCode, stderr, stdout } = await captureExecute(new Crust("test").add(buildCommand), [
			"build",
			"--no-typecheck",
			"--env-file",
			".env.build",
		]);
		if (exitCode !== 0) {
			throw new Error(stderr);
		}
		expect(stdout).toContain("Staged");
		expect(existsSync(join(tmpDir, ".env.build"))).toBe(true);
		expect(readdirSync(tmpDir).filter((name) => name.startsWith(".crust-build-"))).toEqual([]);

		const outPath = stagedBunBinary(tmpDir, "marker-cli", requireHostTarget());
		const run = await runBoundedProcess(outPath, [], {
			cwd: join(tmpDir, ".crust"),
			env: {},
			timeout: 25_000,
		});
		expect(run.exitCode).toBe(0);
		expect(JSON.parse(run.stdout.trim())).toEqual({
			marker: "transformed-by-plugin",
			publicValue: "hello-from-build",
			secretValue: null,
			// Inlined by the driver's `define`, not read from the (empty) environment.
			crustBuild: true,
		});
	}, 30_000);
});

describe.skipIf(hostTarget() === null)(
	"crust build integration — compiled executables and cwd autoloading",
	() => {
		const tmpDir = mkdtempSync(join(tmpdir(), "crust-build-autoload-"));
		const crustPackageDir = resolve(import.meta.dirname, "..");
		const corePath = fileURLToPath(import.meta.resolve("crustjs"));
		// A cwd whose bunfig preload cannot resolve: Bun standalones that autoload
		// bunfig.toml die here with `preload not found` before any user code runs.
		const preloadCwd = join(tmpDir, "unresolvable-preload");
		const cli = join(crustPackageDir, ".crust", "root", "bin", "crust.js");

		beforeAll(() => {
			mkdirSync(preloadCwd, { recursive: true });
			writeFileSync(join(preloadCwd, "bunfig.toml"), 'preload = ["@opentui/solid/preload"]\n');
			writeFileSync(join(preloadCwd, ".env"), "PUBLIC_MESSAGE=from-cwd-env\n");
		});

		afterAll(() => {
			vi.restoreAllMocks();
			rmSync(tmpDir, { recursive: true, force: true });
		});

		it("keeps .env autoloading in compiled executables while ignoring the cwd bunfig", async () => {
			const projectDir = join(tmpDir, "env-project");
			mkdirSync(join(projectDir, "src"), { recursive: true });
			writeFileSync(
				join(projectDir, "src", "cli.ts"),
				`console.log(process.env.PUBLIC_MESSAGE ?? "unset");\n`,
			);
			writePackageJson(projectDir, {
				name: "env-cli",
				version: "0.1.0",
				crust: { artifact: "binary" },
			});
			const cwd = vi.spyOn(process, "cwd").mockReturnValue(projectDir);
			const { exitCode, stderr } = await captureExecute(new Crust("test").add(buildCommand), [
				"build",
				"--no-validate",
				"--no-typecheck",
			]);
			cwd.mockRestore();
			if (exitCode !== 0) {
				throw new Error(stderr);
			}

			const outPath = stagedBunBinary(projectDir, "env-cli", requireHostTarget());
			const run = await runBoundedProcess(outPath, [], {
				cwd: preloadCwd,
				env: {},
				timeout: 4000,
			});
			expect(run.stderr).not.toContain("preload not found");
			expect(run.exitCode).toBe(0);
			expect(run.stdout.trim()).toBe("from-cwd-env");
		});

		it("still runs a resolvable project preload in the snapshot subprocess", async () => {
			const projectDir = join(tmpDir, "preload-project");
			mkdirSync(join(projectDir, "src"), { recursive: true });
			writeFileSync(join(projectDir, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
			writeFileSync(join(projectDir, "preload.ts"), "globalThis.__crustPreloaded = true;\n");
			writeFileSync(
				join(projectDir, "src", "cli.ts"),
				`import { Crust, execute } from ${JSON.stringify(corePath)};
if (globalThis.__crustPreloaded !== true) throw new Error("preload did not run");
await execute(new Crust("preload-cli").action(() => {}));
`,
			);
			writePackageJson(projectDir, {
				name: "preload-cli",
				version: "0.1.0",
				crust: { artifact: "binary" },
			});

			const { exitCode, stderr } = await runBoundedProcess(
				requireTool("node"),
				[cli, "build", "--no-typecheck"],
				{
					cwd: projectDir,
					timeout: 4000,
				},
			);
			expect(stderr).toBe("");
			expect(exitCode).toBe(0);
			expect(existsSync(stagedBunBinary(projectDir, "preload-cli", requireHostTarget()))).toBe(
				true,
			);
		});
	},
);
