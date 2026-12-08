import { transformerMetaHighlight } from "@shikijs/transformers";
import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig, defineDocs } from "fumadocs-mdx/config";
import lastModified from "fumadocs-mdx/plugins/last-modified";
import { createGenerator, remarkAutoTypeTable } from "fumadocs-typescript";

import { packagePageSchema, remarkPackageTable } from "./package-pages.ts";
import { CODE_THEMES, twoslashHovers } from "./twoslash.ts";

const typeScriptGenerator = createGenerator({
	tsconfigPath: "tsconfig.json",
});

// TODO: move to fumadocs-mdx 16 once https://github.com/fuma-nama/fumadocs/issues/4028 is fixed.
// 16.0.0 parses the JSON manifests behind `PACKAGES` as TypeScript while it collects this
// collection, which fails the build. The migration is ready on the branch `build/fumadocs-mdx-16`.
export const docs = defineDocs({
	dir: "content/docs",
	docs: {
		schema: packagePageSchema,
		postprocess: {
			includeProcessedMarkdown: true,
		},
	},
});

export default defineConfig({
	plugins: [lastModified()],
	mdxOptions: {
		// `npm` fences become npm/pnpm/yarn/bun tabs; one selection is shared and remembered site-wide.
		remarkNpmOptions: { persist: { id: "package-manager" } },
		// Auto type table paths are relative to the MDX file that declares them.
		remarkPlugins: [[remarkAutoTypeTable, { generator: typeScriptGenerator }], remarkPackageTable],
		rehypeCodeOptions: {
			themes: CODE_THEMES,
			// Twoslash popups cannot lazy-load grammars, so every fence grammar used in content/ is preloaded (`text` is built in).
			langs: ["ts", "tsx", "sh", "json"],
			transformers: [
				...(rehypeCodeDefaultOptions.transformers ?? []),
				transformerMetaHighlight(),
				...twoslashHovers(),
			],
		},
	},
});
