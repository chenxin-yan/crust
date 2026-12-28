import { createFromSource } from "fumadocs-core/search/server";
import { llms, loader } from "fumadocs-core/source";

import { docs } from "@/lib/collections";
import { ownSite } from "@/lib/faults";
import { uiMessages } from "@/lib/i18n";
import { catalogs, i18n } from "@/lib/locales";
import { absoluteUrl, siteConfig } from "@/lib/seo";

ownSite("docs_markdown", import.meta.url, serveDocsText);
ownSite("docs_render_markdown", import.meta.url, renderMarkdown);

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

async function renderMarkdown(page: ReturnType<typeof source.getPages>[number]) {
	return `# ${page.data.title} (${absoluteUrl(page.url)})

${await page.data.getText("processed")}`;
}

/** Serves `/llms.txt`, `/llms-full.txt` and each page's Markdown at `<page url>.md`. */
export const docsLlms = llms(source, {
	// Sidebar roots are navigation sections, not separately routed llms-full.txt downloads.
	section: () => false,
	renderName(node) {
		const name = typeof node.name === "string" ? node.name : "";
		return node.type === "root" || !node.type ? `${siteConfig.name} ${name}` : name;
	},
	renderUrl: (node) => absoluteUrl(node.url),
	// A direct call keeps the Worker frame named, not an aliased object method.
	renderPage: (page) => renderMarkdown(page),
});

export async function serveDocsText(request: Request) {
	const { pathname, searchParams } = new URL(request.url);
	const lang = searchParams.get("lang");
	if (lang !== null && !i18n.languages.some((locale) => locale === lang)) {
		return new Response("Unsupported language", { status: 400 });
	}
	return (await docsLlms.serve(pathname, lang ?? undefined)) ?? new Response(null, { status: 404 });
}
