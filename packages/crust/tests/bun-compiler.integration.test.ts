/** @module-tag mise */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { expect, it } from "vite-plus/test";

import { build } from "../src/index.ts";
import { BUN_TARGETS } from "../src/targets.ts";
import { floorRuntime, miseRuntime, requireHostTarget, withPathPrefix } from "./helpers.ts";

it("selects Bun by PATH, compiles both ways and preserves runtime dotenv loading", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "crust-compiler-"));
	const target = requireHostTarget();
	const cli = join(import.meta.dirname, "../.crust/root/bin/crust.js");
	const miseBun = miseRuntime("bun", "1.5.0");
	const compile = (bun: string, ...flags: Array<string>) =>
		spawnSync(process.execPath, [cli, "build", "--no-typecheck", "--no-validate", ...flags], {
			cwd,
			env: { ...process.env, PATH: `${dirname(bun)}${delimiter}${process.env.PATH}` },
			encoding: "utf8",
			timeout: 30_000,
		});
	try {
		mkdirSync(join(cwd, "src"));
		writeFileSync(
			join(cwd, "src/cli.ts"),
			`const file = process.argv[2];
if (file) await import(file);
console.log(process.env.CRUST_TEST_DOTENV);`,
		);
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({
				name: "probe",
				version: "1.0.0",
				crust: {
					artifact: "binary",
					aot: true,
					trim: { allow: ["color"], locales: ["en"] },
				},
			}),
		);
		const warnings: Array<string> = [];
		await withPathPrefix(dirname(miseBun), () =>
			build({
				cwd,
				typecheck: false,
				validate: false,
				trim: false,
				onLog(line, stream) {
					if (stream === "stderr") {
						warnings.push(stripVTControlCharacters(line));
					}
				},
			}),
		);
		expect(warnings).toContainEqual(expect.stringMatching(/^warn: TS100064/));
		expect(warnings).not.toContainEqual(expect.stringContaining("\n"));
		const old = floorRuntime("bun");
		expect(compile(old).stderr).toContain("require Bun >=1.5.0");
		const exe = join(
			cwd,
			".crust",
			BUN_TARGETS.info[target].alias,
			"bin",
			`probe-${target}${process.platform === "win32" ? ".exe" : ""}`,
		);
		for (const [flags, mode] of [
			[[], "AOT"],
			[["--aot", "--trim"], "AOT"],
			[["--no-aot", "--trim"], "trim (tools only)"],
			[["--no-aot"], "bytecode · trim"],
		] as const) {
			const result = compile(miseBun, ...flags);
			expect(result.status, result.stderr).toBe(0);
			expect(stripVTControlCharacters(result.stdout)).toContain(mode);
			expect(result.stdout.includes("tools only")).toBe(mode === "trim (tools only)");
			expect(result.stderr.includes("TS100064")).toBe(mode === "AOT");
			expect(result.stderr).not.toContain("compile.trim:");
			writeFileSync(join(cwd, ".env"), "CRUST_TEST_DOTENV=runtime\n");
			const run = spawnSync(exe, [], { cwd, encoding: "utf8", timeout: 5000 });
			expect(run.stdout.trim(), run.stderr).toBe("runtime");
			rmSync(join(cwd, ".env"));
			const fallback = spawnSync(exe, ["-e", "console.log(1)"], {
				cwd,
				env: { ...process.env, BUN_BE_BUN: "1" },
				timeout: 5000,
			});
			expect(fallback.status).toBe(70);
		}
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}, 360_000);
