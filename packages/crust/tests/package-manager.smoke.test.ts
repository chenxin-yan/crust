/**
 * @module-tag network
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Crust } from "@crustjs/core";
import { captureExecute } from "@crustjs/testing";
import { which } from "@crustjs/utils/process";
import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";

import { buildCommand } from "../src/commands/build.ts";
import { reapBoundedProcesses, runBoundedProcess } from "./bounded-process.ts";
import { defined, hostTarget, lastLine } from "./helpers.ts";

const testRoot = mkdtempSync(join(tmpdir(), "crust-smoke-"));
const sampleDir = join(testRoot, "sample");
const stageDir = join(sampleDir, ".crust");
const packDir = join(testRoot, "packs");

async function stageSampleCli() {
	const target = hostTarget();
	if (!target) {
		throw new Error(`Unsupported smoke-test host: ${process.platform}-${process.arch}`);
	}
	rmSync(testRoot, { recursive: true, force: true });
	mkdirSync(join(sampleDir, "src"), { recursive: true });
	writeFileSync(
		join(sampleDir, "src", "cli.ts"),
		`const args = process.argv.slice(2);
console.log(args.join(" ") || "resolver-ok");
`,
	);
	writeFileSync(
		join(sampleDir, "package.json"),
		JSON.stringify({
			name: "@scope/resolver-smoke",
			version: "0.0.1",
			bin: { "resolver-smoke": "src/cli.ts" },
		}),
	);

	const app = new Crust("test").add(buildCommand);
	const cwd = vi.spyOn(process, "cwd").mockReturnValue(sampleDir);
	try {
		const result = await captureExecute(app, [
			"build",
			"--artifact",
			"binary",
			"--target",
			target,
			"--no-validate",
			"--no-typecheck",
		]);
		if (result.exitCode !== 0) {
			throw new Error(result.stderr);
		}
	} finally {
		cwd.mockRestore();
	}
}

async function packStageDir(dir: string): Promise<string> {
	mkdirSync(packDir, { recursive: true });
	const packed = await runBoundedProcess("npm", ["pack", dir], { cwd: packDir, timeout: 25_000 });
	expect(packed.exitCode, packed.stderr).toBe(0);
	return join(packDir, lastLine(packed.stdout));
}

afterEach(reapBoundedProcesses);

afterAll(() => {
	rmSync(testRoot, { recursive: true, force: true });
});

describe.each(["bun", "npm", "pnpm"] as const)("package manager smoke (%s)", (packageManager) => {
	it("installs and runs both the .bin command and root launcher", async () => {
		for (const command of [packageManager, "npm"]) {
			if (!which(command)) {
				throw new Error(`${command} is required for this smoke test.`);
			}
		}

		await stageSampleCli();
		const manifest = JSON.parse(readFileSync(join(stageDir, "manifest.json"), "utf8")) as {
			root: { name: string };
			packages: Array<{ name: string; dir: string }>;
		};
		const platformPackage = defined(manifest.packages[0], "a staged platform package");
		const rootTarball = await packStageDir(resolve(stageDir, "root"));
		const platformTarball = await packStageDir(resolve(stageDir, platformPackage.dir));

		const installDir = join(testRoot, `install-${packageManager}`);
		mkdirSync(installDir, { recursive: true });
		writeFileSync(
			join(installDir, "package.json"),
			JSON.stringify({
				name: `install-${packageManager}`,
				private: true,
				dependencies: {
					[manifest.root.name]: `file:${rootTarball}`,
					[platformPackage.name]: `file:${platformTarball}`,
				},
			}),
		);

		if (packageManager === "pnpm") {
			// The unpublished platform fixture must resolve as the root's optional
			// dependency under pnpm's isolated linker, not just as a direct dependency.
			writeFileSync(
				join(installDir, "pnpm-workspace.yaml"),
				`overrides:\n  ${JSON.stringify(platformPackage.name)}: ${JSON.stringify(`file:${platformTarball}`)}\n`,
			);
		}

		// Audit/funding lookups hit registry endpoints the smoke test does not need;
		// when they degrade, npm blocks on them and the test times out.
		const auditFlags = packageManager === "npm" ? ["--no-audit", "--no-fund"] : [];
		const install = await runBoundedProcess(packageManager, ["install", ...auditFlags], {
			cwd: installDir,
			timeout: 25_000,
		});
		expect(install.exitCode).toBe(0);

		const binPath = join(installDir, "node_modules", ".bin", "resolver-smoke");
		const exec = await runBoundedProcess(binPath, ["smoke-ok"], {
			cwd: installDir,
			timeout: 25_000,
		});
		expect(exec.exitCode).toBe(0);
		expect(exec.stdout.trim()).toBe("smoke-ok");

		// Only the root advertises the bin, so `.bin` is its launcher. Also execute the installed
		// launcher by path.
		const launcherPath = join(
			installDir,
			"node_modules",
			manifest.root.name,
			"bin",
			"resolver-smoke.js",
		);
		const launcher = await runBoundedProcess("node", [launcherPath, "launcher-ok"], {
			cwd: installDir,
			timeout: 25_000,
		});
		expect(launcher.exitCode, launcher.stderr).toBe(0);
		expect(launcher.stdout.trim()).toBe("launcher-ok");
	}, 30_000);
});
