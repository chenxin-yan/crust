import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

it("the toast example prints the selected level and topping", () => {
	const entry = resolve(import.meta.dirname, "../examples/landing/toast.ts");
	for (const level of ["light", "golden", "burnt"]) {
		for (const butter of [false, true]) {
			const run = spawnSync(process.execPath, [entry, level, ...(butter ? ["--butter"] : [])], {
				encoding: "utf8",
				timeout: 5000,
			});
			expect(run.status, run.stderr).toBe(0);
			expect(run.stdout).toBe(level + " toast" + (butter ? " with butter" : "") + "\n");
		}
	}
}, 15_000);

it("the skills example builds, runs and advertises its generated skill", () => {
	const docs = resolve(import.meta.dirname, "..");
	const project = mkdtempSync(join(docs, ".landing-"));
	try {
		mkdirSync(join(project, "src"));
		const entry = join(project, "src/cli.ts");
		copyFileSync(join(docs, "examples/landing/app.ts"), entry);
		copyFileSync(join(docs, "examples/landing/package.json"), join(project, "package.json"));
		// Runtime packages print the same snapshot and file counts without a cross-compiler download.
		const result = spawnSync(
			"bun",
			["run", "crust", "build", "--artifact", "package", "--no-typecheck"],
			{
				cwd: project,
				env: { ...process.env, FORCE_COLOR: "0" },
				encoding: "utf8",
				timeout: 15_000,
			},
		);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout).toContain("Generated · my-cli\n─ crust:skills  7 files");

		const run = (arg: string) => {
			const cli = spawnSync("bun", [entry, arg], {
				cwd: project,
				env: { ...process.env, FORCE_COLOR: "0" },
				encoding: "utf8",
				timeout: 5000,
			});
			expect(cli.status, cli.stderr).toBe(0);
			return cli.stdout.replaceAll("\\", "/").trimEnd();
		};
		expect(run("deploy")).toBe("Deployed");
		const output = run("--help");
		expect(output).toContain("my-cli - Manage deployments");
		expect(output).toContain("my-cli <command> [options]");
		expect(output).toContain("deploy     Deploy the app");
		expect(output).toContain("skills     Manage agent skill installations");
		expect(output).toContain("Source: .crust/root/skills/my-cli");
	} finally {
		rmSync(project, { force: true, recursive: true });
	}
}, 20_000);
