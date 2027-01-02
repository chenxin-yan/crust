import { pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

import { catalogs, pageLocale } from "./locales";

const MODULE_PAGE = /\/modules\/([^/.]+)(?:\/index)?(?:\.[^./]+)?\.mdx$/;

/** Module pages share their description with the modules overview. */
export function packagePageSchema({ path }: { path: string }) {
	const slug = MODULE_PAGE.exec(path)?.[1];
	const locale = pageLocale(path);
	const pkg = CRUST_MODULES.find((item) => item.slug === slug);
	const description =
		pkg && (locale === "en" ? pkg.description : catalogs[locale].descriptions[pkg.slug]);
	return pageSchema.transform((frontmatter, ctx) => {
		if (description === undefined) {
			return frontmatter;
		}
		if (frontmatter.description !== undefined) {
			ctx.addIssue({
				code: "custom",
				path: ["description"],
				message: "module pages take their description from the module registry",
			});
		}
		return { ...frontmatter, description };
	});
}

// The browser runs this whole module to render a page, so it holds only the collection and its
// schema; the loader is in source.ts.
export const docs = defineDocs({
	dir: "content/docs",
	docs: {
		schema: packagePageSchema,
		lastModified: true,
		// Keep remark's Markdown replacements instead of rendering the UI components again.
		postprocess: {
			includeProcessedMarkdown: {
				output: "string",
				filterElement(node) {
					// MDX comments parse as empty expressions, not instructions for readers.
					if (node.type === "mdxFlowExpression" || node.type === "mdxTextExpression") {
						return node.data?.estree?.body.length !== 0;
					}
					return true;
				},
			},
		},
	},
});
