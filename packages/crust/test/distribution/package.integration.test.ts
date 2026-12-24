import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { JsonObject } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { buildCommand } from "../../src/commands/build.ts";
import { reapBoundedProcesses, runBoundedProcess } from "../support/bounded-process.ts";
import { lastLine, readJsonObject, requireTool } from "../support/helpers.ts";

afterEach(reapBoundedProcesses);

// Public build -> npm pack -> install -> execute for a Bun runtime package: the
// installed commands must run under the consumer's Bun, from an unrelated cwd,
// after the source project is gone.
// Also runs on the macOS and Windows CI jobs.
const everyHost = { tags: ["windows", "macos"] };

// Windows shims: npm writes `<command>.cmd`, Bun writes `<command>.exe`.
const bin = (dir: string, command: string) => {
	const base = join(dir, "node_modules", ".bin", command);
	if (process.platform !== "win32") {
		return base;
	}
	return existsSync(`${base}.exe`) ? `${base}.exe` : `${base}.cmd`;
};

describe.skipIf(!which("bun") || !which("npm"))("Bun runtime package", everyHost, () => {
	// Created by the setup, not at collection: a -t filter that skips it also skips afterAll.
	const root = join(tmpdir(), `crust-bun-package-${randomBytes(6).toString("hex")}`);
	const project = join(root, "project");
	const npmConsumer = join(root, "npm-consumer");
	const bunConsumer = join(root, "bun-consumer");
	const elsewhere = join(root, "elsewhere");
	const coreDist = fileURLToPath(import.meta.resolve("crustjs"));
	const extensionsDist = fileURLToPath(import.meta.resolve("crustjs/extensions"));

	let buildOutput: string;
	// Read while the project exists, before anything but the build has run.
	let manifest: JsonObject;
	let stagedPackageJson: JsonObject;
	let stagedNodeModules: boolean;

	afterAll(async () => {
		await reapBoundedProcesses();
		rmSync(root, { recursive: true, force: true });
	});

	beforeAll(async () => {
		mkdirSync(join(project, "src"), { recursive: true });
		mkdirSync(join(project, "assets"), { recursive: true });
		writeFileSync(join(project, "assets", "greeting.txt"), "hello from assets\n");
		// A bare-specifier application dependency that exists only in the source
		// project: the installed command works after the project is deleted only
		// if the bundle inlined it.
		const dependencyDir = join(project, "node_modules", "crust-greeting-dep");
		mkdirSync(dependencyDir, { recursive: true });
		writeFileSync(
			join(dependencyDir, "package.json"),
			JSON.stringify({
				name: "crust-greeting-dep",
				version: "1.0.0",
				type: "module",
				main: "index.js",
			}),
		);
		writeFileSync(join(dependencyDir, "index.js"), 'export const punctuation = "!";\n');
		// Real Crust commands: core and extensions are bundled from their dist by
		// absolute path, an Extension build hook generates man/, and crust.include
		// ships assets/.
		writeFileSync(
			join(project, "src", "greet.ts"),
			`import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineCommand, execute, defineExtension, artifactPath } from ${JSON.stringify(coreDist)};
import { help } from ${JSON.stringify(extensionsDist)};
import { punctuation } from "crust-greeting-dep";
const man = defineExtension("man").build(() => [{ path: "man/bun-greet.1", content: ".Dd" }]);
await execute(defineCommand("bun-greet", { description: "Greets under Bun" })
	.extend(man, help())
	.args({ name: "name", type: "string", required: true })
	.flags({ shout: { type: "boolean" } })
	.action(async ({ args, flags, stdout }) => {
		await new Promise((done) => setTimeout(done, 5));
		const greeting = \`hello \${args.name}\${punctuation}\`;
		stdout(JSON.stringify({
			greeting: flags.shout ? greeting.toUpperCase() : greeting,
			bun: process.versions.bun ?? null,
			asset: readFileSync(join(artifactPath("assets"), "greeting.txt"), "utf8").trim(),
			man: readFileSync(join(artifactPath("man"), "bun-greet.1"), "utf8"),
		}));
	}));
`,
		);
		writeFileSync(
			join(project, "src", "admin.ts"),
			`import { defineCommand, execute } from ${JSON.stringify(coreDist)};
await execute(defineCommand("bun-admin").action(({ stdout, exitCode }) => {
	stdout("admin under " + (process.versions.bun ? "bun" : "node"));
	exitCode(3);
}));
`,
		);
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({
				name: "@scope/bun-package",
				version: "0.1.0",
				bin: { "bun-greet": "src/greet.ts", "bun-admin": "src/admin.ts" },
				crust: { include: ["assets"] },
				dependencies: { "crust-greeting-dep": "1.0.0" },
				engines: { bun: ">=1.0.0" },
			}),
		);

		const app = defineCommand("test").add(buildCommand);
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
		try {
			const result = await captureExecute(app, [
				"build",
				"--artifact",
				"package",
				"--no-typecheck",
			]);
			if (result.exitCode !== 0) {
				throw new Error(result.stderr);
			}
			buildOutput = result.stdout;
		} finally {
			cwd.mockRestore();
		}
		const staged = join(project, ".crust");
		manifest = readJsonObject(join(staged, "manifest.json"));
		stagedPackageJson = readJsonObject(join(staged, "root", "package.json"));
		stagedNodeModules = existsSync(join(staged, "root", "node_modules"));

		const packDir = join(root, "packs");
		mkdirSync(packDir);
		const npm = requireTool("npm");
		const packed = await runBoundedProcess(npm, ["pack", join(staged, "root")], {
			cwd: packDir,
			timeout: 25_000,
		});
		if (packed.exitCode !== 0) {
			throw new Error(packed.stderr);
		}
		// Relative with forward slashes: both npm and Bun accept it on every OS.
		const tarball = `../packs/${lastLine(packed.stdout)}`;

		for (const consumer of [npmConsumer, bunConsumer]) {
			mkdirSync(consumer);
			writeFileSync(
				join(consumer, "package.json"),
				JSON.stringify({
					name: "consumer",
					private: true,
					dependencies: { "@scope/bun-package": `file:${tarball}` },
				}),
			);
		}
		const npmInstall = await runBoundedProcess(npm, ["install", "--no-audit", "--no-fund"], {
			cwd: npmConsumer,
			timeout: 60_000,
		});
		if (npmInstall.exitCode !== 0) {
			throw new Error(npmInstall.stderr);
		}
		const bunInstall = await runBoundedProcess(requireTool("bun"), ["install"], {
			cwd: bunConsumer,
			timeout: 60_000,
		});
		if (bunInstall.exitCode !== 0) {
			throw new Error(bunInstall.stderr);
		}

		// Neither the source project nor its build output is needed any more.
		rmSync(project, { recursive: true, force: true });
		mkdirSync(elsewhere);
	}, 120_000);

	it("installs with npm and bun, runs every command under Bun, and ships assets", async () => {
		expect(buildOutput).toContain("· bun package (default runtime)");
		expect(manifest).toMatchObject({
			runtime: "bun",
			artifact: "package",
			root: { name: "@scope/bun-package", bins: ["bun-greet", "bun-admin"] },
			packages: [],
			publishOrder: ["root"],
		});
		expect(manifest).not.toHaveProperty("embeddedRuntimeVersion");
		expect(stagedPackageJson).toMatchObject({
			bin: { "bun-greet": "bin/bun-greet.js", "bun-admin": "bin/bun-admin.js" },
			files: ["bin", "man", "assets"],
			engines: { bun: ">=1.0.0" },
		});
		expect(stagedPackageJson).not.toHaveProperty("dependencies");
		expect(stagedNodeModules).toBe(false);

		const bunVersion = (
			await runBoundedProcess(requireTool("bun"), ["--version"], { timeout: 10_000 })
		).stdout.trim();

		for (const consumer of [npmConsumer, bunConsumer]) {
			const greet = await runBoundedProcess(bin(consumer, "bun-greet"), ["world", "--shout"], {
				cwd: elsewhere,
				timeout: 25_000,
			});
			expect(greet.exitCode, greet.stderr).toBe(0);
			expect(JSON.parse(greet.stdout.trim())).toEqual({
				greeting: "HELLO WORLD!",
				bun: bunVersion,
				asset: "hello from assets",
				man: ".Dd",
			});

			const help = await runBoundedProcess(bin(consumer, "bun-greet"), ["--help"], {
				cwd: elsewhere,
				timeout: 25_000,
			});
			expect(help.exitCode, help.stderr).toBe(0);
			expect(help.stdout).toContain("Greets under Bun");

			const missing = await runBoundedProcess(bin(consumer, "bun-greet"), [], {
				cwd: elsewhere,
				timeout: 25_000,
			});
			expect(missing.exitCode).toBe(2);
			expect(missing.stderr).toContain('Missing required argument "<name>"');

			const admin = await runBoundedProcess(bin(consumer, "bun-admin"), [], {
				cwd: elsewhere,
				timeout: 25_000,
			});
			expect(admin.exitCode, admin.stderr).toBe(3);
			expect(admin.stdout.trim()).toBe("admin under bun");
		}

		// Build-only protocol variables cannot turn the finished bundle into a snapshot run.
		const snapshotPath = join(root, "snapshot.json");
		const protocol = await runBoundedProcess(bin(npmConsumer, "bun-greet"), ["protocol"], {
			cwd: elsewhere,
			env: {
				...process.env,
				CRUST_INTERNAL_SNAPSHOT_PATH: snapshotPath,
				CRUST_INTERNAL_BUILD_OUT_DIR: join(root, "hooks"),
			},
			timeout: 25_000,
		});
		expect(protocol.exitCode, protocol.stderr).toBe(0);
		expect(JSON.parse(protocol.stdout.trim())).toMatchObject({ greeting: "hello protocol!" });
		expect(existsSync(snapshotPath)).toBe(false);
		expect(existsSync(join(root, "hooks"))).toBe(false);

		// Native Bun package execution resolves the installed bin, still under Bun.
		const bunRun = await runBoundedProcess(requireTool("bun"), ["run", "bun-greet", "bun"], {
			cwd: bunConsumer,
			timeout: 25_000,
		});
		expect(bunRun.exitCode, bunRun.stderr).toBe(0);
		expect(JSON.parse(bunRun.stdout.trim())).toMatchObject({
			greeting: "hello bun!",
			bun: bunVersion,
		});
	}, 120_000);

	// Windows starts no file by its shebang.
	it.skipIf(process.platform === "win32")(
		"leaves the installed command needing the consumer's Bun on PATH",
		async () => {
			const withoutBun = await runBoundedProcess(bin(npmConsumer, "bun-greet"), ["world"], {
				cwd: elsewhere,
				env: { PATH: "/nonexistent" },
				timeout: 25_000,
			});
			expect(withoutBun.exitCode).not.toBe(0);
			expect(withoutBun.stdout).not.toContain("hello");
		},
		30_000,
	);
});
