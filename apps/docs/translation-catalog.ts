import { globSync, readFileSync, writeFileSync } from "node:fs";

import { metaSchema } from "fumadocs-core/source/schema";

import { MODULE_PAGES } from "./package-pages.ts";

export function writeSourceCatalog() {
	// Send only sidebar labels to GT, never the slugs or page ordering directives.
	const headings = new Set<string>();
	for (const path of globSync("content/docs/**/meta.json")) {
		const meta = metaSchema.parse(JSON.parse(readFileSync(path, "utf8")));
		if (meta.title) {
			headings.add(meta.title);
		}
		for (const page of meta.pages ?? []) {
			const heading = /^---(.+)---$/.exec(page)?.[1];
			if (heading) {
				headings.add(heading);
			}
		}
	}

	const labels = [...headings];
	labels.sort();
	const catalog = {
		descriptions: Object.fromEntries(MODULE_PAGES.map((pkg) => [pkg.slug, pkg.description])),
		headings: Object.fromEntries(labels.map((heading) => [heading, heading])),
		package: "Package",
		import: "Import",
		description: "Description",
	};
	writeFileSync("src/messages/en/catalog.json", JSON.stringify(catalog, null, 2) + "\n");
}
