import { pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

const MODULE_PAGE = /\/modules\/([^/]+?)(?:\/index)?\.mdx$/;

/** Module pages share their description with the overview and landing page. */
export function packagePageSchema({ path }: { path: string }) {
	const slug = MODULE_PAGE.exec(path)?.[1];
	const description = CRUST_MODULES.find((pkg) => pkg.slug === slug)?.description;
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
// schema; the loader and its server-only plugins are in source.ts.
export const docs = defineDocs({
	dir: "content/docs",
	docs: {
		schema: packagePageSchema,
		lastModified: true,
	},
});
