import type { SearchResult } from "fumadocs-core/search/client";

import { track } from "./analytics";
import { ownSite } from "./faults";
import { localizedPath } from "./locales";

ownSite("docs_results", import.meta.url, pageUrls);

function pageUrls({ items }: SearchResult) {
	return items.flatMap((item) => (item.type === "page" ? [item.url] : []));
}

// Fumadocs retains results between visits. Keep only the last displayed
// count, not the query. No displayed results is distinct from zero matches.
export function createSearchVisit() {
	let edited = false;
	let displayed: number | undefined;
	return {
		edit() {
			edited = true;
		},
		show(data: SearchResult) {
			// A retained list can still be selected, but isn't a new search.
			if (edited) {
				displayed = pageUrls(data).length;
			}
		},
		select(data: SearchResult, url: string) {
			edited = false;
			// Heading, text and table matches share their page's rank.
			const pages = pageUrls(data);
			const path = url.split(/[?#]/, 1)[0];
			const index = pages.indexOf(path);
			if (index < 0) {
				return;
			}
			track({
				event: "search_completed",
				result_count: pages.length,
				selected: true,
				selected_position: index + 1,
				selected_page: localizedPath(path, "en"),
			});
		},
		dismiss() {
			if (edited && displayed !== undefined) {
				track({ event: "search_completed", result_count: displayed, selected: false });
			}
			edited = false;
			displayed = undefined;
		},
	};
}
