import { transformerMetaHighlight } from "@shikijs/transformers";
import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig } from "fumadocs-mdx/config";
import { createGenerator, remarkAutoTypeTable } from "fumadocs-typescript";

import { remarkPackageTable } from "./package-pages.ts";
import { CODE_THEMES, twoslashHovers } from "./twoslash.ts";

const typeScriptGenerator = createGenerator({
	tsconfigPath: "tsconfig.json",
});

export default defineConfig({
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
