import { globSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { pageSchema } from "fumadocs-core/source/schema";
import { dynamic } from "fumadocs-mdx/runtime/dynamic";
import { VFile } from "vfile";
import { describe, expect, it } from "vite-plus/test";

import { MODULE_PACKAGES, packagePageSchema, remarkPackageTable } from "../package-pages";
import type { MdastRoot } from "../package-pages";
// oxlint-disable-next-line import/no-namespace -- fumadocs-mdx `dynamic` takes the config module itself and enumerates its exports.
import * as sourceConfig from "../source.config";
import { PACKAGES } from "../src/lib/packages";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const modulesDir = fileURLToPath(new URL("../content/docs/modules/", import.meta.url));

// Published packages without a module page: workspace-internal utilities, and the
// project scaffolder, which the Quick Start covers.
const WITHOUT_MODULE_PAGE = new Set(["@crustjs/utils", "create-crust"]);

const published = globSync("packages/*/package.json", { cwd: repoRoot }).flatMap((path) => {
	const manifest: unknown = JSON.parse(readFileSync(`${repoRoot}${path}`, "utf8"));
	if (typeof manifest !== "object" || manifest === null) {
		throw new Error(`${path} is not a JSON object`);
	}
	if ("private" in manifest && manifest.private) {
		return [];
	}
	if (!("name" in manifest) || typeof manifest.name !== "string") {
		throw new Error(`${path} has no name`);
	}
	const description = "description" in manifest ? manifest.description : undefined;
	return [{ name: manifest.name, description, slug: basename(dirname(path)) }];
});

it("every published package with a module page is in PACKAGES under its directory name", () => {
	const documented = published.filter((pkg) => !WITHOUT_MODULE_PAGE.has(pkg.name));
	expect(
		Object.fromEntries(Object.entries(PACKAGES).map(([slug, pkg]) => [slug, pkg.name])),
	).toEqual(Object.fromEntries(documented.map((pkg) => [pkg.slug, pkg.name])));
	// Sorted in place: the docs app's `lib` is ES2022, without `toSorted`.
	const moduleSlugs = MODULE_PACKAGES.map((pkg) => pkg.slug);
	const packageSlugs = Object.keys(PACKAGES);
	moduleSlugs.sort();
	packageSlugs.sort();
	expect(moduleSlugs).toEqual(packageSlugs);
});

type Content = MdastRoot["children"][number];
type Cell = Extract<Content, { type: "table" }>["children"][number]["children"][number];

interface CellContent {
	text?: string;
	url?: string;
}

/** A cell's first child: its text, or a link's URL and the text of the link's first child. */
function cellContent(cell: Cell | undefined): CellContent {
	const [child] = cell?.children ?? [];
	if (child?.type === "link") {
		const [label] = child.children;
		return { url: child.url, text: label && "value" in label ? label.value : undefined };
	}
	return { text: child && "value" in child ? child.value : undefined };
}

const packageTable = (group: string): Content => ({
	type: "mdxJsxFlowElement",
	name: "PackageTable",
	attributes: [{ type: "mdxJsxAttribute", name: "group", value: group }],
	children: [],
});
const expand = (children: Array<Content>) => {
	const tree: MdastRoot = { type: "root", children };
	remarkPackageTable()(tree, new VFile({ path: "index.mdx" }));
	return tree.children;
};

describe("remarkPackageTable", () => {
	it("renders the overview groups in sidebar order with package.json descriptions", () => {
		const overview = readFileSync(`${modulesDir}index.mdx`, "utf8");
		const groups = [...overview.matchAll(/^<PackageTable group="([^"]+)" \/>$/gm)].map(
			([, group]) => group ?? "",
		);
		const tables = expand(groups.map(packageTable));
		const rows = tables.map((table) => {
			if (table.type !== "table") {
				throw new Error(`expected a table, got a ${table.type}`);
			}
			const [header, ...body] = table.children;
			expect(header?.children.map((cell) => cellContent(cell).text)).toEqual([
				"Module",
				"Description",
			]);
			return body.map(({ children: [link, description] }) => ({
				name: cellContent(link).text,
				url: cellContent(link).url,
				description: cellContent(description).text,
			}));
		});
		const descriptions = Object.fromEntries(published.map((pkg) => [pkg.name, pkg.description]));
		const expectedRow = (slug: string) => ({
			name: `@crustjs/${slug}`,
			url: `/docs/modules/${slug}`,
			description: descriptions[`@crustjs/${slug}`],
		});
		expect(Object.fromEntries(groups.map((group, index) => [group, rows[index]]))).toEqual({
			spine: ["core", "extensions", "completion", "crust", "man", "skills"].map(expectedRow),
			"add-on": ["effect", "env", "config", "mcp", "openapi", "testing"].map(expectedRow),
			standalone: ["auth", "create", "progress", "prompts", "store", "style", "tui"].map(
				expectedRow,
			),
		});
	});

	it("keeps every package row in processed Markdown and search records", async () => {
		const create = await dynamic(sourceConfig, {
			environment: "dynamic",
			root: "",
			configPath: "source.config.ts",
			outDir: ".source",
		});
		const [page] = (
			await create.docs("docs", "content/docs", {}, [
				{
					info: { path: "modules/index.mdx", fullPath: `${modulesDir}index.mdx` },
					data: { title: "Overview" },
				},
			])
		).docs;
		const processed = await page.getText("processed");
		const { structuredData } = await page.load();

		expect(processed).not.toContain("<PackageTable");
		for (const { name, slug, description } of MODULE_PACKAGES) {
			expect(processed).toContain(`[\`${name}\`](/docs/modules/${slug})`);
			const records = structuredData.contents.filter(({ content }) =>
				content.includes(description),
			);
			expect(records).toHaveLength(1);
			expect(records[0]?.content).toContain(`| \`${name}\` `);
		}
	});

	it("keeps other nodes and rejects an unknown group", () => {
		const paragraph: Content = { type: "paragraph", children: [] };
		expect(expand([paragraph])).toEqual([paragraph]);
		expect(() => expand([packageTable("core")])).toThrow(
			'index.mdx from <PackageTable>: unknown group "core"',
		);
	});
});

const validate = (path: string, data: unknown) =>
	packagePageSchema({ path })["~standard"].validate(data);

describe("module page frontmatter", () => {
	const pages = globSync(["*.mdx", "*/index.mdx"], { cwd: modulesDir });

	it.each(pages)("%s shows its package.json description", async (page) => {
		const path = `${modulesDir}${page}`;
		const data = frontmatter(readFileSync(path, "utf8")).data;
		const declared = pageSchema.parse(data);
		const result = await validate(path, data);
		const slug = page.replace(/(\/index)?\.mdx$/, "");
		const pkg = published.find((candidate) => candidate.slug === slug);
		expect(result).toEqual({
			value: { ...declared, description: pkg ? pkg.description : declared.description },
		});
	});

	it("rejects a frontmatter description on a package page", async () => {
		const result = await validate(`${modulesDir}core.mdx`, { title: "Core", description: "Copy" });
		expect(result.issues?.map((issue) => issue.message)).toEqual([
			"package pages take their description from package.json",
		]);
	});
});
