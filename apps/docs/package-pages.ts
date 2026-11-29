import type { StructuredDataContent } from "fumadocs-core/mdx-plugins";
import { markdownTable, replaceSource } from "fumadocs-core/mdx-plugins/stringifier";
import { tableRowToStructuredData } from "fumadocs-core/search";
import { pageSchema } from "fumadocs-core/source/schema";

import changesetConfig from "../../.changeset/config.json" with { type: "json" };
import modulesMeta from "./content/docs/modules/meta.json" with { type: "json" };
import { isPackageSlug, PACKAGES } from "./src/lib/packages.ts";
import type { PackageManifest } from "./src/lib/packages.ts";

// Build-time only: kept out of src/lib/packages.ts so the client bundle does not ship it.
export const PACKAGE_GROUPS = ["spine", "add-on", "standalone"] as const;

type PackageGroup = (typeof PACKAGE_GROUPS)[number];

// content/docs/modules/index.mdx states these rules above its tables: the spine is the fixed
// changeset release group, add-ons require Core as a peer, and standalone libraries are the rest.
function packageGroup({
	name,
	peerDependencies,
	peerDependenciesMeta,
}: PackageManifest): PackageGroup {
	if (changesetConfig.fixed.some((group) => group.includes(name))) {
		return "spine";
	}
	if (
		peerDependencies?.["@crustjs/core"] !== undefined &&
		peerDependenciesMeta?.["@crustjs/core"]?.optional !== true
	) {
		return "add-on";
	}
	return "standalone";
}

/** Module packages in sidebar order (modules/meta.json), with their overview group. */
export const MODULE_PACKAGES = modulesMeta.pages.filter(isPackageSlug).map((slug) => ({
	slug,
	name: PACKAGES[slug].name,
	description: PACKAGES[slug].description,
	group: packageGroup(PACKAGES[slug]),
}));

// `modules/<slug>.mdx` or `modules/<slug>/index.mdx`; the slug is only a package page if PACKAGES has it.
const MODULE_PAGE = /\/modules\/([^/]+?)(?:\/index)?\.mdx$/;

/** Package pages take their description from package.json; a frontmatter copy is rejected so it cannot drift. */
export function packagePageSchema({ path }: { path: string }) {
	const slug = MODULE_PAGE.exec(path)?.[1];
	const description =
		slug !== undefined && isPackageSlug(slug) ? PACKAGES[slug].description : undefined;
	return pageSchema.transform((frontmatter, ctx) => {
		if (description === undefined) {
			return frontmatter;
		}
		if (frontmatter.description !== undefined) {
			ctx.addIssue({
				code: "custom",
				path: ["description"],
				message: "package pages take their description from package.json",
			});
		}
		return { ...frontmatter, description };
	});
}

/** The mdast subtree, typed only as far as remarkPackageTable reads and writes it. */
export interface MdastNode {
	type: string;
	name?: string | null;
	attributes?: Array<{ type: string; name?: string; value?: string | { type: string } | null }>;
	position?: { start: { line: number; column: number } };
	children?: Array<MdastNode>;
	value?: string;
	url?: string;
	align?: Array<null>;
	data?: { structuredData?: { contents: Array<StructuredDataContent> } };
}

type SourceFile = Parameters<typeof replaceSource>[0];
type SourceNode = Parameters<typeof replaceSource>[1];

const tableCell = (...children: Array<MdastNode>): MdastNode => ({ type: "tableCell", children });
const tableText = (value: string): MdastNode => ({ type: "text", value });

/** Expands top-level `<PackageTable group="..." />` into a Markdown table, so search and llms.txt see the rows too. */
export function remarkPackageTable() {
	return (tree: MdastNode, file: { path: string }) => {
		tree.children = tree.children?.map((node) => {
			if (node.type !== "mdxJsxFlowElement" || node.name !== "PackageTable") {
				return node;
			}
			const location = node.position
				? `${file.path}:${node.position.start.line}:${node.position.start.column}`
				: file.path;
			const value = node.attributes?.find((attribute) => attribute.name === "group")?.value;
			const group = PACKAGE_GROUPS.find((candidate) => candidate === value);
			if (group === undefined) {
				throw new Error(
					`${location} from <PackageTable>: unknown group ${JSON.stringify(value)}, expected one of ${PACKAGE_GROUPS.join(", ")}`,
				);
			}
			const packages = MODULE_PACKAGES.filter((pkg) => pkg.group === group);
			if (packages.length === 0) {
				throw new Error(`${location} from <PackageTable>: group "${group}" has no packages`);
			}
			for (const pkg of packages) {
				if (!pkg.description) {
					throw new Error(
						`${location} from <PackageTable>: ${pkg.name} has no package.json description`,
					);
				}
			}
			const header = ["Module", "Description"];
			const rows = packages.map((pkg) => [
				`[\`${pkg.name}\`](/docs/modules/${pkg.slug})`,
				pkg.description,
			]);
			// Processed Markdown and search records are sliced from the authored source, so a generated
			// table node alone only renders: register its Markdown and its rows explicitly.
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the plugin types the tree and file only as far as it reads them, and `replaceSource` takes the full mdast node and VFile types of the objects unified passes.
			replaceSource(file as SourceFile, node as SourceNode, markdownTable([header, ...rows]));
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
					...packages.map((pkg) => ({
						type: "tableRow",
						children: [
							tableCell({
								type: "link",
								url: `/docs/modules/${pkg.slug}`,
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
