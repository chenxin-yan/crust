import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

import { FEATURES } from "../apps/docs/src/components/landing/content.ts";

it("the landing build transcript matches the skills example", () => {
	const docs = resolve(import.meta.dirname, "../apps/docs");
	const project = mkdtempSync(join(docs, ".landing-"));
	try {
		mkdirSync(join(project, "src"));
		const entry = join(project, "src/cli.ts");
		copyFileSync(join(docs, "examples/landing/app.ts"), entry);
		copyFileSync(join(docs, "examples/landing/package.json"), join(project, "package.json"));
		// Runtime packages print the same snapshot and file counts without a cross-compiler download.
		const result = spawnSync(
			"bun",
			[
				resolve(import.meta.dirname, "../packages/crust/src/cli.ts"),
				"build",
				"--artifact",
				"package",
				"--no-typecheck",
			],
			{
				cwd: project,
				env: { ...process.env, FORCE_COLOR: "0" },
				encoding: "utf8",
				timeout: 15_000,
			},
		);
		expect(result.status, result.stderr).toBe(0);
		const build = FEATURES.find((feature) => feature.code === "build");
		const lines = build?.output.flatMap((line) =>
			line.kind === "out" && line.text !== "…" ? [line.text] : [],
		);
		expect(result.stdout.replaceAll("\\", "/")).toContain(lines?.join("\n"));

		const skills = FEATURES.find((feature) => feature.code === "app");
		const help = skills?.output.slice(skills.output.findIndex((line) => line.kind === "run") + 1);
		const cli = spawnSync("bun", [entry, "--help"], {
			cwd: project,
			env: { ...process.env, FORCE_COLOR: "0" },
			encoding: "utf8",
			timeout: 5000,
		});
		expect(cli.status, cli.stderr).toBe(0);
		expect(
			cli.stdout
				.replaceAll("\\", "/")
				.trimEnd()
				.split("\n")
				.map((text) => ({ kind: "out", text })),
		).toEqual(help);
	} finally {
		rmSync(project, { force: true, recursive: true });
	}
}, 20_000);
