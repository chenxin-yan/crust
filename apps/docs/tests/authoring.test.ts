import { spawnSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

const docs = resolve(import.meta.dirname, "..");
const repo = resolve(docs, "../..");

// The installable Markdown must work without a checkout, but shared code belongs to the docs examples.
const shared = [
	["auth", "SKILL", "modules/auth", "client"],
	["crustjs", "references/contexts", "api/crust", "define", "root", "run", "at"],
	["crustjs", "references/testing", "modules/testing", "interactive"],
	["effect", "SKILL", "modules/effect", "schemas"],
	["mcp", "SKILL", "modules/mcp", "extension"],
	["progress", "SKILL", "modules/progress", "spinner"],
	["prompts", "references/testing", "modules/prompts", "custom"],
	["store", "SKILL", "modules/store", "lock"],
] as const;

it("keeps the skills' embedded recipes in sync with the checked docs examples", () => {
	for (const [pkg, page, source, ...regions] of shared) {
		const name = pkg === "crustjs" ? pkg : `crust-${pkg}`;
		const skill = readFileSync(join(repo, `packages/${pkg}/skills/${name}/${page}.md`), "utf8");
		const example = readFileSync(join(docs, `examples/${source}.ts`), "utf8");
		for (const region of regions) {
			// Imports can be shared across regions in docs. Each skill has its own standalone imports.
			const body = example
				.split(`//#region ${region}\n`)[1]
				?.split("//#endregion")[0]
				?.replaceAll(/^import .+;\n|^.*\[!code .+\n/gm, "")
				.trim();
			if (!body) {
				throw new Error(`Missing example: ${source}.ts#${region}`);
			}
			expect(skill, `${name}: ${source}.ts#${region}`).toContain(body);
		}
	}
});

it("typechecks each published TypeScript block as a standalone module", () => {
	// Resolve dependencies from the documentation project, not the package that owns a skill.
	const dir = mkdtempSync(join(docs, "node_modules/.authoring-"));
	try {
		const files: Array<string> = [];
		for (const path of globSync("packages/*/skills/**/*.md", { cwd: repo })) {
			const source = readFileSync(join(repo, path), "utf8");
			for (const [index, match] of [...source.matchAll(/^```ts\n([\s\S]*?)^```/gm)].entries()) {
				const file = join(dir, `${path.replaceAll(/[/\\]/g, "-")}-${index}.ts`);
				writeFileSync(file, match[1] ?? "");
				files.push(file);
			}
		}
		expect(files.length).toBeGreaterThan(0);
		const result = spawnSync(
			process.execPath,
			[
				join(repo, "node_modules/typescript/bin/tsc"),
				"--ignoreConfig",
				"--types",
				"node",
				"--strict",
				"--noEmit",
				"--skipLibCheck",
				"--module",
				"preserve",
				"--target",
				"esnext",
				...files,
			],
			{ cwd: docs, encoding: "utf8", timeout: 30_000 },
		);
		expect(result.status, result.stdout + result.stderr).toBe(0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 40_000);
