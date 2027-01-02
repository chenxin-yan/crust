// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"handleDisabledFileLoadingAsSuccess":true}}
import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vite-plus/test";

import { docsPages } from "../../telemetry/docs-pages";
import { i18n, localeFromPath, localizedPath, searchIndexPath } from "../src/lib/locales";
import { absoluteUrl, siteConfig } from "../src/lib/seo";

const root = join(import.meta.dirname, "../dist/client");

it("publishes the benchmark run and links to the report used for this build", () => {
	const html = readFileSync(join(root, "index.html"), "utf8");
	const page = new DOMParser().parseFromString(html, "text/html");
	const section = page.querySelector("#benchmarks");
	expect(section?.querySelector("time")?.dateTime).toBe(CRUST_BENCHMARKS.date);
	expect(section?.querySelector("a")?.getAttribute("href")).toBe(
		`${siteConfig.githubUrl}/blob/${CRUST_BENCHMARKS.ref}/benchmarks/results.md#command-scaling`,
	);
});

it.each(i18n.languages)("prerenders the %s search index", (locale) => {
	const path = searchIndexPath(locale);
	const file = statSync(join(root, path));
	expect(file.isFile() && file.size > 0, path).toBe(true);
});

it("offers one-click agent setup next to the install command in the hero", () => {
	const html = readFileSync(join(root, "index.html"), "utf8");
	const doc = new DOMParser().parseFromString(html, "text/html");
	expect(doc.querySelector(".beacon button.prompt-copy")?.getAttribute("aria-label")).toBe(
		"Copy prompt",
	);
});

it("matches the collector allowlist and resolves links against the rendered heading IDs", () => {
	const pages = new Map<string, Set<string>>();
	const titles = new Map<string, string>();
	const links: Array<{ from: string; url: URL }> = [];
	for (const file of globSync("**/index.html", { cwd: root })) {
		const path = `/${file.replaceAll("\\", "/")}`.replace(/\/index\.html$/, "") || "/";
		const html = readFileSync(join(root, file), "utf8");
		const doc = new DOMParser().parseFromString(html, "text/html");
		const canonical = doc.head.querySelectorAll('link[rel="canonical"]');
		expect(
			Array.from(canonical, (link) => link.getAttribute("href")),
			path,
		).toEqual([absoluteUrl(path)]);
		const locale = localeFromPath(path);
		expect(doc.head.querySelector('link[rel="describedby"]')?.getAttribute("href"), path).toBe(
			absoluteUrl(locale === "en" ? "/llms.txt" : `/llms.txt?lang=${locale}`),
		);
		const markdown = doc.head.querySelector('link[rel="alternate"][type="text/markdown"]');
		expect(markdown?.getAttribute("href"), path).toBe(
			localizedPath(path, "en").startsWith("/docs") ? absoluteUrl(`${path}.md`) : undefined,
		);
		expect(doc.head.querySelectorAll("title"), path).toHaveLength(1);
		const title = doc.title.trim();
		expect(title, path).not.toBe("");
		const key = `${localeFromPath(path)}: ${title}`;
		expect(titles.get(key), `${path} shares title ${title}`).toBeUndefined();
		titles.set(key, path);
		pages.set(path, new Set(Array.from(doc.querySelectorAll("[id]"), (element) => element.id)));
		for (const link of doc.querySelectorAll("a[href]")) {
			const url = new URL(link.getAttribute("href") ?? "", absoluteUrl(path));
			if (
				url.origin === siteConfig.siteUrl &&
				localizedPath(url.pathname, "en").startsWith("/docs") &&
				!url.pathname.endsWith(".md")
			) {
				links.push({ from: path, url });
			}
		}
	}
	const english = [...pages.keys()].filter((path) => path === "/docs" || path.startsWith("/docs/"));
	expect(english).toContain("/docs");
	expect(new Set(english)).toEqual(new Set(docsPages()));
	const broken = new Set<string>();
	for (const { from, url } of links) {
		const ids = pages.get(url.pathname.replace(/\/$/, ""));
		if (!ids || (url.hash && !ids.has(decodeURIComponent(url.hash.slice(1))))) {
			broken.add(`${from} → ${url.pathname}${url.hash}`);
		}
	}
	expect(broken).toEqual(new Set());
}, 30_000);
