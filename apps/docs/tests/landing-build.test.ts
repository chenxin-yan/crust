import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

import { FEATURES } from "../src/components/landing/content.ts";

function transcript(code: "build" | "app") {
	const feature = FEATURES.find((item) => item.code === code);
	if (!feature) {
		throw new Error(`Missing landing example: ${code}`);
	}
	return feature.output.flatMap((line) =>
		line.kind === "out" && line.text !== "…" ? [line.text] : [],
	);
}

it("the landing build transcript matches the skills example", () => {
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
		const lines = transcript("build");
		const deployed = lines.pop();
		expect(result.stdout).toContain(lines.join("\n"));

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
		expect(run("deploy")).toBe(deployed);
		const output = run("--help");
		expect(output).toContain(transcript("app").join("\n"));
		expect(output).toContain("Source: .crust/root/skills/my-cli");
	} finally {
		rmSync(project, { force: true, recursive: true });
	}
}, 20_000);
