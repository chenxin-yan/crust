import { globSync } from "node:fs";
import { resolve } from "node:path";

import { createGetUrl, getSlugs } from "fumadocs-core/source";

// Resolve public URLs from filenames, without compiling MDX or loading the docs router.
export function docsPages() {
	const url = createGetUrl("/docs");
	const files = globSync("**/*.mdx", {
		cwd: resolve(import.meta.dirname, "../docs/content/docs"),
		exclude: ["**/*.*.mdx"],
	});
	return files.map((file) => url(getSlugs(file.replaceAll("\\", "/"))));
}
