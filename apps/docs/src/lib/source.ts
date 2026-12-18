import { llms, loader } from "fumadocs-core/source";

import { docs } from "@/lib/collections";
import { uiMessages } from "@/lib/i18n";
import { catalogs, i18n } from "@/lib/locales";

const content = docs.toFumadocsSource();
// Share sidebar structure while translating only folder names and separators.
for (const file of content.files.filter((item) => item.type === "meta")) {
	for (const locale of i18n.languages) {
		if (locale === "en") {
			continue;
		}
		const { headings } = catalogs[locale];
		const { title, pages } = file.data;
		content.files.push({
			...file,
			locale,
			data: {
				...file.data,
				title:
					file.path === "meta.json" ? uiMessages[locale].docs : title && (headings[title] ?? title),
				pages: pages?.map((page) =>
					page.replace(/^---(.+)---$/, (label, key: string) =>
						headings[key] ? `---${headings[key]}---` : label,
					),
				),
			},
		});
	}
}

export const source = loader({
	i18n,
	source: content,
	baseUrl: "/docs",
});

/** Serves `/llms.txt`, `/llms-full.txt` and each page's Markdown at `<page url>.md`. */
export const docsLlms = llms(source, {
	// Sidebar roots are navigation sections, not separately routed llms-full.txt downloads.
	section: () => false,
	renderPage: async (page) => `# ${page.data.title} (${page.url})

${await page.data.getText("processed")}`,
});
