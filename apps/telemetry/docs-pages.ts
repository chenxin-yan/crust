import { globSync } from "node:fs";
import { resolve } from "node:path";

import { DOMParser, onWarningStopParsing } from "@xmldom/xmldom";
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

// Only the deployment build needs the live contract. A tag can exist before the site ships.
export async function publishedPages() {
	const sitemap = new URL("https://crustjs.com/sitemap.xml");
	const response = await fetch(sitemap, {
		redirect: "error",
		cache: "no-store",
		signal: AbortSignal.timeout(10_000),
	});
	if (!response.ok) {
		throw new Error(`Published sitemap returned ${response.status}`);
	}
	const parser = new DOMParser({ onError: onWarningStopParsing });
	const document = parser.parseFromString(await response.text(), "application/xml");
	const pages = new Set<string>();
	for (const loc of document.getElementsByTagName("loc")) {
		const url = new URL(loc.textContent ?? "");
		if (
			url.origin === sitemap.origin &&
			!url.search &&
			!url.hash &&
			(url.pathname === "/docs" || url.pathname.startsWith("/docs/"))
		) {
			pages.add(url.pathname);
		}
	}
	if (document.documentElement?.localName !== "urlset" || !pages.has("/docs")) {
		throw new Error("Missing published docs in sitemap");
	}
	return [...pages];
}
