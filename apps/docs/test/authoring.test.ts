import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

import { pageLocale } from "../src/lib/locales";
import { removeOrphanedMessages } from "../translation-catalog";
import { finalizePage, removeOrphanedPages } from "../translation-mdx";

const docs = resolve(import.meta.dirname, "..");
const repo = resolve(docs, "../..");

it("removes generated pages only when their English source is gone", () => {
	const dir = mkdtempSync(join(docs, "node_modules/.translations-"));
	try {
		for (const file of ["kept.mdx", "kept.ja.mdx", "gone.zh-Hans.mdx", "other.name.mdx"]) {
			writeFileSync(join(dir, file), "");
		}
		removeOrphanedPages(dir);
		expect(new Set(globSync("*.mdx", { cwd: dir }))).toEqual(
			new Set(["kept.ja.mdx", "kept.mdx", "other.name.mdx"]),
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it("prunes renamed message files without deleting the generated catalog or new translations", () => {
	const dir = mkdtempSync(join(docs, "node_modules/.messages-"));
	try {
		for (const locale of ["en", "ja"]) {
			mkdirSync(join(dir, locale));
			writeFileSync(join(dir, locale, "catalog.json"), "{}");
			writeFileSync(join(dir, locale, "new.json"), "{}");
		}
		writeFileSync(join(dir, "ja/old.json"), "{}");
		removeOrphanedMessages(dir);
		expect(new Set(globSync("*.json", { cwd: join(dir, "ja") }))).toEqual(
			new Set(["catalog.json", "new.json"]),
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it("restores indented CLI examples without changing GT's heading IDs on repeated syncs", async () => {
	const source = "## Usage\n\n```sh\ncli --paginate\n```";
	const translated = "## Uso [#usage]\n\n  ```sh\n  cli --páginas\n  ```";
	const expected = translated.replace("--páginas", "--paginate");
	expect(await finalizePage(source, translated, "test.es.mdx")).toBe(expected);
	expect(await finalizePage(source, expected, "test.es.mdx")).toBe(expected);
});

it.each([
	["## Uso", "test.es.mdx: expected h2 #usage, found h2 #uso"],
	["### Uso [#usage]", "test.es.mdx: expected h2 #usage, found h3 #usage"],
	["## Uso [#other]", "test.es.mdx: expected h2 #usage, found h2 #other"],
	["Sin título", "test.es.mdx, found 0"],
])("rejects broken translated headings: %s", async (translated, diagnostic) => {
	await expect(finalizePage("## Usage", translated, "test.es.mdx")).rejects.toThrow(diagnostic);
});

it("checks nested MDX headings but ignores heading-like comments in examples", async () => {
	const source = "<Step>\n### Install\n</Step>\n\n```sh\n# Output\n```";
	const translated = source.replace("### Install", "### Instalar [#install]");
	expect(await finalizePage(source, translated, "test.es.mdx")).toBe(translated);
	await expect(
		finalizePage(source, translated.replace("###", "##"), "test.es.mdx"),
	).rejects.toThrow("h3 #install");
});

it("rejects translations with missing or mismatched examples", async () => {
	const source = "```ts\nrun()\n```\n\n```sh\ncli\n```";
	await expect(finalizePage(source, "", "test.es.mdx")).rejects.toThrow("Missing code blocks");
	await expect(
		finalizePage(source, "```sh\ncli\n```\n\n```ts\nrun()\n```", "test.es.mdx"),
	).rejects.toThrow("Unexpected code block");
});

// The installable Markdown must work without a checkout, but shared code belongs to the docs examples.
const shared = [
	["auth", "SKILL", "modules/auth", "client"],
	["crustjs", "references/contexts", "api/crust", "define", "root"],
	["crustjs", "references/io", "guide/diagnostics", "report", "inspect"],
	["crustjs", "references/testing", "modules/testing", "interactive"],
	["effect", "SKILL", "modules/effect", "schemas"],
	["log", "SKILL", "modules/log", "machine"],
	["mcp", "SKILL", "modules/mcp", "extension"],
	["progress", "SKILL", "modules/progress", "spinner"],
	["prompts", "references/testing", "modules/prompts", "custom"],
	["store", "SKILL", "modules/store", "lock"],
	["style", "SKILL", "modules/style", "control"],
] as const;

function exampleRegion(source: string, region: string): string {
	const example = readFileSync(join(docs, `examples/${source}.ts`), "utf8");
	const body = example.split(`//#region ${region}\n`)[1]?.split("//#endregion")[0];
	if (!body) {
		throw new Error(`Missing example: ${source}.ts#${region}`);
	}
	return body;
}

it("keeps the skills' embedded recipes in sync with the checked docs examples", () => {
	for (const [pkg, page, source, ...regions] of shared) {
		const name = pkg === "crustjs" ? pkg : `crust-${pkg}`;
		const skill = readFileSync(join(repo, `packages/${pkg}/skills/${name}/${page}.md`), "utf8");
		for (const region of regions) {
			// Imports can be shared across regions in docs. Each skill has its own standalone imports.
			const body = exampleRegion(source, region)
				.replaceAll(/^import .+;\n|^.*\[!code .+\n/gm, "")
				.trim();
			expect(body, `${source}.ts#${region}`).not.toBe("");
			expect(skill, `${name}: ${source}.ts#${region}`).toContain(body);
		}
	}
});

it("typechecks skill blocks and module quick examples as standalone TypeScript", () => {
	// Resolve dependencies from the documentation project, not the package that owns a skill.
	const dir = mkdtempSync(join(docs, "node_modules/.authoring-"));
	try {
		const files: Array<string> = [];
		// A complete example file can type-check even if its displayed region omits an import.
		for (const path of globSync("content/docs/modules/**/*.mdx", { cwd: docs })) {
			if (pageLocale(path) !== "en") {
				continue;
			}
			const page = readFileSync(join(docs, path), "utf8");
			const opening = page.split(/^## (?:Quick example|Usage)$/m, 2)[1]?.split(/^## /m, 1)[0];
			const quick = opening?.match(
				/<include lang="ts"[^>]*>\s*\S*\/examples\/([\w/-]+)\.ts#([\w-]+)/,
			);
			if (quick) {
				const [, source, region] = quick;
				const file = join(dir, `${source.replaceAll("/", "-")}.ts`);
				writeFileSync(file, exampleRegion(source, region));
				files.push(file);
			}
		}
		expect(files.length).toBeGreaterThan(0);
		const quickCount = files.length;
		for (const path of globSync("packages/*/skills/**/*.md", { cwd: repo })) {
			const source = readFileSync(join(repo, path), "utf8");
			for (const [index, match] of [...source.matchAll(/^```ts\n([\s\S]*?)^```/gm)].entries()) {
				const file = join(dir, `${path.replaceAll(/[/\\]/g, "-")}-${index}.ts`);
				writeFileSync(file, match[1] ?? "");
				files.push(file);
			}
		}
		expect(files.length).toBeGreaterThan(quickCount);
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
