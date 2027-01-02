import { createFromSource } from "fumadocs-core/search/server";
import { llms, loader } from "fumadocs-core/source";

import { docs } from "@/lib/collections";
import { homeMessages, uiMessages } from "@/lib/i18n";
import { catalogs, i18n } from "@/lib/locales";
import { absoluteUrl, siteConfig } from "@/lib/seo";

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

export function serveSearchIndex(locale: string) {
	if (!i18n.languages.some((lang) => lang === locale)) {
		return new Response(null, { status: 404 });
	}
	return createFromSource({
		...source,
		getPages: () => source.getPages(locale),
	}).staticGET();
}

/** Serves `/llms.txt`, `/llms-full.txt` and each page's Markdown at `<page url>.md`. */
export const docsLlms = llms(source, {
	// Sidebar roots are navigation sections, not separately routed llms-full.txt downloads.
	section: () => false,
	renderName(node) {
		const name = typeof node.name === "string" ? node.name : "";
		return node.type === "root" || !node.type ? `${siteConfig.name} ${name}` : name;
	},
	renderDescription(node, { lang }) {
		if (!node.type || node.type === "root") {
			const locale = i18n.languages.find((code) => code === lang);
			if (locale && locale !== "en") {
				return homeMessages[locale].description;
			}
			return "Build TypeScript CLIs with Crust. See Quick start for new or existing projects, AI agent setup for bundled skills, and Modules for extensions and standalone libraries.";
		}
		return typeof node.description === "string" ? node.description : "";
	},
	renderUrl: (node) => absoluteUrl(node.url),
	renderPage: async (page) => `# ${page.data.title} (${absoluteUrl(page.url)})

${await page.data.getText("processed")}`,
});

export async function serveDocsText(request: Request) {
	const { pathname, searchParams } = new URL(request.url);
	const lang = searchParams.get("lang") ?? i18n.defaultLanguage;
	if (!i18n.languages.some((locale) => locale === lang)) {
		return new Response("Unsupported language", { status: 400 });
	}
	return (await docsLlms.serve(pathname, lang)) ?? new Response(null, { status: 404 });
}
