import { globSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { getTableOfContents } from "fumadocs-core/content/toc";
import { pageSchema } from "fumadocs-core/source/schema";
import remarkMdx from "remark-mdx";
import { VFile } from "vfile";
import { describe, expect, it } from "vite-plus/test";

import { MODULE_PAGES, remarkPackageTable } from "../package-pages";
import type { MdastRoot } from "../package-pages";
import { docs, packagePageSchema } from "../src/lib/collections";
import { catalogs, pageLocale } from "../src/lib/locales";
import { PACKAGES } from "../src/lib/packages";

it("lists the build CLI's binary targets under the right runtime", async () => {
	const { BUN_TARGET_NAMES, NODE_TARGET_NAMES } = await import("@crustjs/cli/metadata");
	const page = readFileSync(join(modulesDir, "crust.mdx"), "utf8");
	const rows = page.match(/^\| `bun-[^\n]+/gm) ?? [];
	const targets = (column: number) =>
		rows.flatMap((row) =>
			Array.from((row.split("|")[column] ?? "").matchAll(/`([^`]+)`/g), (match) => match[1]),
		);
	expect(new Set(targets(1))).toEqual(new Set(BUN_TARGET_NAMES));
	expect(new Set(targets(2))).toEqual(new Set(NODE_TARGET_NAMES));
});

it("the API overview lists every runtime export of Core", async () => {
	const core = await import("crustjs");
	const overview = readFileSync(new URL("../content/docs/api/index.mdx", import.meta.url), "utf8");
	const entries = overview.matchAll(/^\| \[?`(\w+)/gm);
	expect(new Set(Array.from(entries, (match) => match[1]))).toEqual(new Set(Object.keys(core)));
});

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const modulesDir = fileURLToPath(new URL("../content/docs/modules/", import.meta.url));

// Published packages without a module page: workspace-internal utilities, and the
// project scaffolder, which the Quick start page covers.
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
	const slug = manifest.name === "crustjs" ? "core" : basename(dirname(path));
	return [{ name: manifest.name, description, slug }];
});

it("PACKAGES lists each documented package once under its module slug", () => {
	const documented = published.filter((pkg) => !WITHOUT_MODULE_PAGE.has(pkg.name));
	expect(
		Object.fromEntries(Object.entries(PACKAGES).map(([slug, pkg]) => [slug, pkg.name])),
	).toEqual(Object.fromEntries(documented.map((pkg) => [pkg.slug, pkg.name])));
	// Sorted in place: the docs app's `lib` is ES2022, without `toSorted`.
	const moduleSlugs = MODULE_PAGES.filter((page) => page.group !== "module").map(
		(page) => page.slug,
	);
	const packageSlugs = Object.keys(PACKAGES);
	moduleSlugs.sort();
	packageSlugs.sort();
	expect(moduleSlugs).toEqual(packageSlugs);
});

it("each framework module page links to an exported subpath", () => {
	for (const page of MODULE_PAGES.filter((entry) => entry.group === "module")) {
		expect(Object.hasOwn(PACKAGES.core.exports, `./${page.slug}`)).toBe(true);
	}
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

it("keeps setup choices and links readable without MDX controls in agent Markdown", async () => {
	const quick = await docs.getPage("quick-start.mdx")?.getText("processed");
	expect(quick).not.toMatch(/<\/?(?:Steps?|Tabs?)\b/);
	expect(quick).toContain("**Node.js**");
	expect(quick).toContain("**Bun**");
	expect(quick).toContain("npx --yes create-crust@latest my-cli");
	expect(quick).toContain("defineCommand(");
	const overview = await docs.getPage("index.mdx")?.getText("processed");
	expect(overview).toContain(
		"[Modules](/docs/modules): Choose Extensions and standalone libraries",
	);
	expect(overview).not.toContain("<Card");
	const effect = await docs.getPage("modules/effect.mdx")?.getText("processed");
	expect(effect).toContain("**Warning: Single copy of effect**");
	const flags = await docs.getPage("guide/arguments-and-flags.mdx")?.getText("processed");
	expect(flags).not.toContain("{/*");
});

describe("remarkPackageTable", () => {
	it("distinguishes exported framework subpaths from installable packages in sidebar order", () => {
		const overview = readFileSync(`${modulesDir}index.mdx`, "utf8");
		const groups = [...overview.matchAll(/^<PackageTable group="([^"]+)" \/>$/gm)].map(
			([, group]) => group ?? "",
		);
		const tables = expand(groups.map(packageTable));
		const rows = tables.map((table, index) => {
			if (table.type !== "table") {
				throw new Error(`expected a table, got a ${table.type}`);
			}
			const [header, ...body] = table.children;
			expect(header?.children.map((cell) => cellContent(cell).text)).toEqual([
				groups[index] === "module" ? "Import" : "Package",
				"Description",
			]);
			return body.map(({ children: [link, description] }) => ({
				name: cellContent(link).text,
				url: cellContent(link).url,
				description: cellContent(description).text,
			}));
		});
		const moduleDescription = expect.stringMatching(/\S/);
		const expectedRow = (slug: string) => {
			const pkg = published.find((candidate) => candidate.slug === slug);
			return {
				name: pkg?.name ?? `crustjs/${slug}`,
				url: `/docs/modules/${slug}`,
				description: pkg ? pkg.description : moduleDescription,
			};
		};
		expect(Object.fromEntries(groups.map((group, index) => [group, rows[index]]))).toEqual({
			spine: ["core", "crust"].map(expectedRow),
			module: [
				"extensions",
				"completion",
				"config",
				"env",
				"man",
				"openapi",
				"skills",
				"testing",
			].map(expectedRow),
			integration: ["effect", "mcp"].map(expectedRow),
			standalone: [
				"style",
				"format",
				"log",
				"prompts",
				"progress",
				"tui",
				"auth",
				"store",
				"create",
			].map(expectedRow),
		});
	});

	it("keeps every package row in processed Markdown and search records", async () => {
		const page = docs.getPage("modules/index.mdx");
		if (!page) {
			throw new Error("modules/index.mdx is not in the docs collection");
		}
		const processed = await page.getText("processed");
		const { structuredData } = await page.load();

		expect(processed).not.toContain("<PackageTable");
		for (const { name, slug, description } of MODULE_PAGES) {
			expect(processed).toContain(`[\`${name}\`](/docs/modules/${slug})`);
			const records = structuredData.contents.filter(({ content }) =>
				content.includes(description),
			);
			expect(records).toHaveLength(1);
			expect(records[0]?.content).toContain(`| \`${name}\` `);
		}
	});

	it("keeps other nodes and rejects an unknown group", () => {
		expect(expand([{ type: "paragraph", children: [] }])).toEqual([
			{ type: "paragraph", children: [] },
		]);
		expect(() => expand([packageTable("core")])).toThrow(
			'index.mdx from <PackageTable>: unknown group "core"',
		);
	});
});

const validate = (path: string, data: unknown) =>
	packagePageSchema({ path })["~standard"].validate(data);

it("keeps the opening sections consistent across English reference pages", async () => {
	const paths = globSync(["*.mdx", "extensions/*.mdx"], { cwd: modulesDir });
	for (const path of paths) {
		if (pageLocale(path) !== "en" || path === "index.mdx") {
			continue;
		}
		const { content } = frontmatter(readFileSync(join(modulesDir, path), "utf8"));
		const headings = await getTableOfContents(content, [remarkMdx]);
		const sections = headings.filter(({ depth }) => depth === 2).map(({ title }) => title);
		let opening = ["Install", "Quick example"];
		if (dirname(path) === "extensions" && basename(path) !== "index.mdx") {
			opening = sections.includes("Options")
				? ["Usage", "Options", "Behavior"]
				: ["Usage", "Behavior"];
		}
		expect(sections.slice(0, opening.length), path).toEqual(opening);
	}
});

describe("module page frontmatter", () => {
	const pages = globSync(["*.mdx", "*/index*.mdx"], { cwd: modulesDir });

	it.each(pages)("%s shows its package or subpath description", async (page) => {
		const path = `${modulesDir}${page}`;
		const data = frontmatter(readFileSync(path, "utf8")).data;
		const declared = pageSchema.parse(data);
		const result = await validate(path, data);
		const locale = pageLocale(page);
		const slug = page.replace(/(\/index)?(?:\.[^.]+)?\.mdx$/, "");
		const pageDescription =
			locale === "en"
				? MODULE_PAGES.find((entry) => entry.slug === slug)?.description
				: catalogs[locale].descriptions[slug];
		expect(result).toEqual({
			value: { ...declared, description: pageDescription ?? declared.description },
		});
	});

	it("rejects a frontmatter description on a package page", async () => {
		const result = await validate(`${modulesDir}core.mdx`, { title: "Core", description: "Copy" });
		expect(result.issues?.map((issue) => issue.message)).toEqual([
			"module pages take their description from the module registry",
		]);
	});
});
