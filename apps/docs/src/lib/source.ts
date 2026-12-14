import { llms, loader } from "fumadocs-core/source";

import { docs } from "@/lib/collections";

export const source = loader({
	source: docs.toFumadocsSource(),
	baseUrl: "/docs",
});

/** Serves `/llms.txt`, `/llms-full.txt` and each page's Markdown at `<page url>.md`. */
export const docsLlms = llms(source, {
	// Sidebar roots are navigation sections, not separately routed llms-full.txt downloads.
	section: () => false,
	renderPage: async (page) => `# ${page.data.title} (${page.url})

${await page.data.getText("processed")}`,
});
