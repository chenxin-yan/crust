import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

it("the editable greeting prints the displayed text and JSON for the same input", () => {
	const entry = resolve(import.meta.dirname, "../examples/landing/hello.ts");
	for (const name of ["", "Ada Lovelace", "--help"]) {
		const message = "Hello, " + (name || "world") + "!";
		for (const json of [false, true]) {
			const args = name.startsWith("-") ? ["--", name] : name ? [name] : [];
			const run = spawnSync(process.execPath, [entry, ...(json ? ["--json"] : []), ...args], {
				encoding: "utf8",
				timeout: 5000,
			});
			expect(run.status, run.stderr).toBe(0);
			expect(run.stdout).toBe((json ? JSON.stringify({ message }) : message) + "\n");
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
