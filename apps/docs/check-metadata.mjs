import assert from "node:assert/strict";
import { globSync, readFileSync, statSync } from "node:fs";

import { i18n, localeFromPath, localizedPath } from "./src/lib/locales.ts";
import { absoluteUrl } from "./src/lib/seo.ts";

// Check the final head after the router combines root and page metadata.
const titles = new Map();
const pages = new Map(
	globSync("**/index.html", { cwd: "dist/client" }).map((file) => [
		`/${file.replaceAll("\\", "/")}`.replace(/\/index\.html$/, "") || "/",
		file,
	]),
);
assert.ok(pages.has("/docs"), "No prerendered docs index");
for (const [path, file] of pages) {
	const canonical = [];
	const alternates = new Map();
	const meta = new Map();
	const capture = (key) => ({
		element(el) {
			assert.ok(!meta.has(key), `${path}: duplicate ${key}`);
			meta.set(key, el.getAttribute("content"));
		},
	});
	let title = "";
	let titleCount = 0;
	new globalThis.HTMLRewriter()
		.on("head title", {
			element() {
				titleCount++;
			},
			text(chunk) {
				title += chunk.text;
			},
		})
		.on("head link", {
			element(el) {
				const href = el.getAttribute("href");
				if (el.getAttribute("rel") === "canonical") {
					canonical.push(href);
				}
				if (el.getAttribute("rel") === "alternate") {
					const lang = el.getAttribute("hreflang");
					assert.ok(!alternates.has(lang), `${path}: duplicate hreflang for ${lang}`);
					alternates.set(lang, href);
				}
			},
		})
		.on('head meta[name="description"]', capture("description"))
		.on('head meta[property="og:url"]', capture("og:url"))
		.on('head meta[property="og:image"]', capture("og:image"))
		.on('head meta[name="twitter:image"]', capture("twitter:image"))
		.transform(readFileSync(`dist/client/${file}`, "utf8"));

	assert.equal(titleCount, 1, `${path}: expected one title`);
	assert.ok(
		title.trim() && meta.get("description")?.trim(),
		`${path}: missing title or description`,
	);
	const key = `${localeFromPath(path)}: ${title}`;
	assert.ok(!titles.has(key), `${path} and ${titles.get(key)} share the title ${title}`);
	titles.set(key, path);
	assert.deepEqual(canonical, [absoluteUrl(path)], `${path}: wrong canonical`);
	assert.equal(meta.get("og:url"), absoluteUrl(path), `${path}: wrong og:url`);
	for (const lang of i18n.languages) {
		const target = localizedPath(path, lang);
		assert.ok(pages.has(target), `${path}: missing translation at ${target}`);
		assert.equal(alternates.get(lang), absoluteUrl(target), `${path}: wrong hreflang for ${lang}`);
	}
	assert.ok(meta.get("og:image"), `${path}: missing og:image`);
	const image = new URL(meta.get("og:image"));
	assert.equal(image.href, absoluteUrl(image.pathname), `${path}: expected a local preview image`);
	assert.ok(
		statSync(`dist/client${image.pathname}`, { throwIfNoEntry: false })?.isFile(),
		`${path}: missing ${image.pathname}`,
	);
	assert.equal(meta.get("twitter:image"), image.href, `${path}: wrong twitter:image`);
}
