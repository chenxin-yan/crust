import { markdownTable, replaceSource } from "fumadocs-core/mdx-plugins/stringifier";
import { tableRowToStructuredData } from "fumadocs-core/search";

import changesetConfig from "../../.changeset/config.json" with { type: "json" };
import modulesMeta from "./content/docs/modules/meta.json" with { type: "json" };
import { catalogs, localizedPath, pageLocale } from "./src/lib/locales.ts";
import { isModuleSlug, MODULES, PACKAGES } from "./src/lib/packages.ts";
import type { PackageManifest } from "./src/lib/packages.ts";

const PACKAGE_GROUPS = ["spine", "module", "integration", "standalone"] as const;

type PackageGroup = (typeof PACKAGE_GROUPS)[number];

// content/docs/modules/index.mdx states these rules above its tables: the spine is the fixed
// changeset release group, integrations require crustjs as a peer, and standalone libraries are the rest.
function packageGroup({
	name,
	peerDependencies,
	peerDependenciesMeta,
}: PackageManifest): PackageGroup {
	if (changesetConfig.fixed.some((group) => group.includes(name))) {
		return "spine";
	}
	if (peerDependencies?.crustjs !== undefined && peerDependenciesMeta?.crustjs?.optional !== true) {
		return "integration";
	}
	return "standalone";
}

/** Only public module metadata reaches the browser, in sidebar order. */
export const MODULE_PAGES = modulesMeta.pages.flatMap((slug, index, pages) => {
	if (!isModuleSlug(slug)) {
		return [];
	}
	const heading = pages[index - 1]?.match(/^---(.+)---$/)?.[1];
	const entry = MODULES[slug];
	const pkg = typeof entry === "string" ? PACKAGES.core : entry;
	return [
		{
			slug,
			heading,
			name: typeof entry === "string" ? `${pkg.name}/${slug}` : pkg.name,
			version: pkg.version,
			description: typeof entry === "string" ? entry : pkg.description,
			group: typeof entry === "string" ? ("module" as const) : packageGroup(pkg),
		},
	];
});

type SourceFile = Parameters<typeof replaceSource>[0];
type SourceNode = Parameters<typeof replaceSource>[1];
/** The mdast tree unified passes a remark plugin. */
export type MdastRoot = Extract<SourceNode, { type: "root" }>;
type RootContent = MdastRoot["children"][number];
type Table = Extract<RootContent, { type: "table" }>;
type TableRow = Table["children"][number];
type TableCell = TableRow["children"][number];
type PhrasingContent = TableCell["children"][number];
type JsxAttribute = Extract<RootContent, { type: "mdxJsxFlowElement" }>["attributes"][number];

const tableCell = (...children: Array<PhrasingContent>): TableCell => ({
	type: "tableCell",
	children,
});
const tableText = (value: string): PhrasingContent => ({ type: "text", value });

/** Expands top-level `<PackageTable group="..." />` into a Markdown table, so search and llms.txt see the rows too. */
export function remarkPackageTable() {
	return (tree: MdastRoot, file: SourceFile) => {
		tree.children = tree.children.map((node): RootContent => {
			if (node.type !== "mdxJsxFlowElement" || node.name !== "PackageTable") {
				return node;
			}
			const location = node.position
				? `${file.path}:${node.position.start.line}:${node.position.start.column}`
				: file.path;
			const value = node.attributes.find(
				(attribute: JsxAttribute) =>
					attribute.type === "mdxJsxAttribute" && attribute.name === "group",
			)?.value;
			const group = PACKAGE_GROUPS.find((candidate) => candidate === value);
			if (group === undefined) {
				throw new Error(
					`${location} from <PackageTable>: unknown group ${JSON.stringify(value)}, expected one of ${PACKAGE_GROUPS.join(", ")}`,
				);
			}
			const locale = pageLocale(file.path);
			const catalog = locale === "en" ? undefined : catalogs[locale];
			const packages = MODULE_PAGES.filter((pkg) => pkg.group === group).map((pkg) => ({
				name: pkg.name,
				url: localizedPath(`/docs/modules/${pkg.slug}`, locale),
				description: catalog?.descriptions[pkg.slug] ?? pkg.description,
			}));
			if (packages.length === 0) {
				throw new Error(`${location} from <PackageTable>: group "${group}" has no packages`);
			}
			for (const pkg of packages) {
				if (!pkg.description) {
					throw new Error(`${location} from <PackageTable>: ${pkg.name} has no description`);
				}
			}
			const header = [
				group === "module" ? (catalog?.import ?? "Import") : (catalog?.package ?? "Package"),
				catalog?.description ?? "Description",
			];
			const rows = packages.map((pkg) => [`[\`${pkg.name}\`](${pkg.url})`, pkg.description]);
			// Processed Markdown and search records are sliced from the authored source, so a generated
			// table node alone only renders: register its Markdown and its rows explicitly.
			replaceSource(file, node, markdownTable([header, ...rows]));
			return {
				type: "table",
				align: [null, null],
				data: {
					structuredData: {
						// Search records drop links, like those remark-structure slices from authored tables.
						contents: packages.map((pkg) =>
							tableRowToStructuredData({
								table: `package-table-${group}`,
								header,
								row: [`\`${pkg.name}\``, pkg.description],
							}),
						),
					},
				},
				children: [
					{
						type: "tableRow",
						children: header.map((cell) => tableCell(tableText(cell))),
					},
					...packages.map((pkg): TableRow => ({
						type: "tableRow",
						children: [
							tableCell({
								type: "link",
								url: pkg.url,
								children: [{ type: "inlineCode", value: pkg.name }],
							}),
							tableCell(tableText(pkg.description)),
						],
					})),
				],
			};
		});
	};
}
