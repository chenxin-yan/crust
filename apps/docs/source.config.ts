import { transformerMetaHighlight } from "@shikijs/transformers";
import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier";
import { defineConfig } from "fumadocs-mdx/config";
import { createGenerator, remarkAutoTypeTable } from "fumadocs-typescript";

import { remarkPackageTable } from "./package-pages.ts";
import type { MdastRoot } from "./package-pages.ts";
import { CODE_THEMES, twoslashHovers } from "./twoslash.ts";

const typeScriptGenerator = createGenerator({
	tsconfigPath: "tsconfig.json",
});

// Flatten layout components only in Markdown. Keep tab labels, warnings and links
// so agents can distinguish alternatives without the interactive controls.
function remarkAgentMarkdown() {
	return (tree: MdastRoot, file: Parameters<typeof replaceSource>[0]) => {
		function visit(
			parent: MdastRoot | Extract<MdastRoot["children"][number], { type: "mdxJsxFlowElement" }>,
		) {
			for (const node of parent.children) {
				if (node.type !== "mdxJsxFlowElement" || !node.name) {
					continue;
				}
				visit(node);
				const attr = (name: string) => {
					const value = node.attributes.find(
						(a) => a.type === "mdxJsxAttribute" && a.name === name,
					)?.value;
					return typeof value === "string" ? value : undefined;
				};
				switch (node.name) {
					case "Steps":
					case "Step":
					case "Tabs":
					case "Cards":
						replaceSource(file, node, (s) => s.inner(node) + "\n", "markdown");
						break;
					case "Tab":
					case "Callout": {
						const type = attr("type");
						const kind = type === "warn" ? "Warning" : (type ?? "Note");
						const label =
							node.name === "Tab"
								? attr("value")
								: [kind, attr("title")].filter(Boolean).join(": ");
						if (!label) {
							break;
						}
						replaceSource(file, node, (s) => `**${label}**\n\n${s.inner(node)}\n`, "markdown");
						break;
					}
					case "Card": {
						const title = attr("title");
						const href = attr("href");
						if (title && href) {
							const description = attr("description");
							const link = `- [${title}](${href})`;
							replaceSource(file, node, description ? `${link}: ${description}` : link, "markdown");
						}
						break;
					}
					case "CommunityLinks":
						replaceSource(file, node, "", "markdown");
				}
			}
		}
		visit(tree);
	};
}

export default defineConfig({
	mdxOptions: {
		// `npm` fences become npm/pnpm/yarn/bun tabs; one selection is shared and remembered site-wide.
		remarkNpmOptions: { persist: { id: "package-manager" } },
		// Auto type table paths are relative to the MDX file that declares them.
		remarkPlugins: [
			[remarkAutoTypeTable, { generator: typeScriptGenerator }],
			remarkPackageTable,
			remarkAgentMarkdown,
		],
		rehypeCodeOptions: {
			themes: CODE_THEMES,
			// Twoslash popups cannot lazy-load grammars. Preload the ones they need.
			langs: ["ts", "tsx", "sh", "json"],
			transformers: [
				...(rehypeCodeDefaultOptions.transformers ?? []),
				transformerMetaHighlight(),
				...twoslashHovers(),
			],
		},
	},
});
