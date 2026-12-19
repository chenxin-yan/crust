import assert from "node:assert/strict";

import { staticClient } from "fumadocs-core/search/client/orama-static";

import { i18n, localeFromPath, searchIndexPath } from "./src/lib/locales.ts";

// Use the browser client against the built files. A live route can mask a missing asset in preview.
for (const locale of i18n.languages) {
	const from = new URL(`./dist/client${searchIndexPath(locale)}`, import.meta.url).href;
	const client = staticClient({ from, locale });
	const results = await client.search(locale === "en" ? "quick" : "crust");
	assert(results.length > 0, `Empty search results for ${locale}`);
	assert(
		results.every(({ url }) => localeFromPath(url) === locale),
		`Wrong locale for ${locale}`,
	);
	if (locale === "en") {
		assert(
			results.some(({ url }) => url === "/docs/quick-start"),
			"Missing Quick start result",
		);
	}
}
