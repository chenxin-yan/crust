/** @module-tag mise */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { expect, it } from "vite-plus/test";

import { build } from "../../src/index.ts";
import type { BuildOptions } from "../../src/index.ts";
import { BUN_TARGETS } from "../../src/targets.ts";
import {
	floorRuntime,
	miseRuntime,
	requireHostTarget,
	withPathPrefix,
} from "../support/helpers.ts";

it("selects Bun by PATH, compiles both ways and preserves runtime dotenv loading", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "crust-compiler-"));
	const target = requireHostTarget();
	const cli = join(import.meta.dirname, "../../.crust/root/bin/crust.js");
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
		const configured = { aot: true, trim: { allow: ["color"], locales: ["en"] } };
		const configure = (options: Pick<BuildOptions, "aot" | "trim">) =>
			writeFileSync(
				join(cwd, "package.json"),
				JSON.stringify({
					name: "probe",
					version: "1.0.0",
					crust: { artifact: "binary", ...options },
				}),
			);
		configure(configured);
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
		for (const [bun, options, flags, mode] of [
			[old, {}, [], "bytecode"],
			[miseBun, {}, [], "bytecode · trim (tools only)"],
			[miseBun, {}, ["--no-trim"], "bytecode"],
			[miseBun, { trim: false }, [], "bytecode"],
			[miseBun, { trim: false }, ["--trim"], "bytecode · trim (tools only)"],
			[miseBun, {}, ["--aot"], "AOT · trim"],
			[miseBun, configured, [], "AOT · trim"],
			[miseBun, configured, ["--no-trim"], "AOT"],
			[miseBun, configured, ["--no-aot"], "bytecode · trim"],
		] as const) {
			configure(options);
			const result = compile(bun, ...flags);
			expect(result.status, result.stderr).toBe(0);
			const output = stripVTControlCharacters(result.stdout);
			expect(output).toContain(mode);
			expect(output.includes(" · trim")).toBe(mode.includes("trim"));
			expect(output.includes("tools only")).toBe(mode.includes("tools only"));
			expect(result.stderr.includes("TS100064")).toBe(mode.startsWith("AOT"));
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
			expect(fallback.status).toBe(mode === "bytecode" ? 0 : 70);
		}
		configure({});
		expect(compile(old, "--trim").stderr).toContain("require Bun >=1.5.0");
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}, 360_000);
