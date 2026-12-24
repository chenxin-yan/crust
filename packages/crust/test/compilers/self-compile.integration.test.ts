/** @module-tag mise */
import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { expect, it } from "vite-plus/test";

import pkg from "../../package.json";
import { BUN_TARGETS } from "../../src/targets.ts";
import { linkFramework, miseRuntime, requireHostTarget } from "../support/helpers.ts";

it("builds a typed CLI with experimental AOT and bytecode builds of Crust using external Bun", () => {
	const bun = miseRuntime("bun", "1.5.0");
	const path = `${dirname(bun)}${delimiter}${process.env.PATH}`;
	const target = requireHostTarget();
	const root = join(import.meta.dirname, "../..");
	const cwd = mkdtempSync(join(tmpdir(), "crust-self-build-"));
	const fixture = join(cwd, "fixture");
	const run = (dir: string, command: string, args: Array<string>) => {
		const result = spawnSync(command, args, {
			cwd: dir,
			env: { ...process.env, PATH: path, NO_UPDATE_NOTIFIER: "1" },
			encoding: "utf8",
			timeout: 60_000,
		});
		expect(result.status, `${result.error?.message ?? ""}${result.stdout}${result.stderr}`).toBe(0);
		return result.stdout;
	};
	try {
		// Only this fixture targets Bun binaries. Production ships a Node package.
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({
				...pkg,
				crust: { ...pkg.crust, runtime: "bun", artifact: "binary" },
			}),
		);
		for (const file of pkg.crust.include) {
			cpSync(join(root, file), join(cwd, file), { recursive: true });
		}
		symlinkSync(join(root, "src"), join(cwd, "src"), "junction");
		symlinkSync(join(root, "node_modules"), join(cwd, "node_modules"), "junction");
		mkdirSync(join(fixture, "src"), { recursive: true });
		linkFramework(fixture);
		writeFileSync(
			join(fixture, "package.json"),
			JSON.stringify({
				name: "hello",
				version: "1.0.0",
				type: "module",
				crust: { runtime: "bun", artifact: "package" },
			}),
		);
		writeFileSync(
			join(fixture, "tsconfig.json"),
			JSON.stringify({
				compilerOptions: { target: "ESNext", module: "NodeNext", skipLibCheck: true },
			}),
		);
		writeFileSync(
			join(fixture, "src/cli.ts"),
			`import { defineCommand, execute } from "crustjs";
await execute(defineCommand("hello").action(({ stdout }) => stdout("hello from the fixture")));
`,
		);
		for (const aot of [false, true]) {
			const selfBuild = run(cwd, bun, [
				"src/cli.ts",
				"build",
				"--no-typecheck",
				"--target",
				target,
				...(aot ? ["--aot"] : ["--no-trim"]),
			]);
			expect(selfBuild).toContain(aot ? "AOT" : "bytecode");
			expect(selfBuild.includes(" · trim")).toBe(aot);
			const cli = join(
				cwd,
				".crust",
				BUN_TARGETS.info[target].alias,
				"bin",
				`crust-${target}${process.platform === "win32" ? ".exe" : ""}`,
			);
			const output = run(fixture, cli, ["build"]);
			expect(output).toContain("Type check");
			expect(output).toContain("Snapshot");
			expect(run(fixture, bun, [".crust/root/bin/hello.js"]).trim()).toBe("hello from the fixture");
			const timings = Array.from({ length: 5 }, () => {
				const start = performance.now();
				run(fixture, cli, ["--version"]);
				return performance.now() - start;
			}).toSorted((a, b) => a - b);
			if (process.env.GITHUB_STEP_SUMMARY) {
				appendFileSync(
					process.env.GITHUB_STEP_SUMMARY,
					`- crust --version (${aot ? "AOT + trim" : "bytecode"}), median of five: ${timings[2]?.toFixed(1)} ms\n`,
				);
			}
		}
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}, 480_000);
