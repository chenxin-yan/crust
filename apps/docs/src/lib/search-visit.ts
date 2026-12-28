import type { SearchResult } from "fumadocs-core/search/client";

import { track } from "./analytics";
import { localizedPath } from "./locales";

function reportResults({ items }: SearchResult, selection?: string) {
	const pages = items.flatMap((item) => (item.type === "page" ? [item.url] : []));
	if (!selection) {
		track({ event: "search_completed", result_count: pages.length, selected: false });
		return;
	}
	// Heading, text and table matches all belong to the same page rank.
	const path = selection.split(/[?#]/, 1)[0];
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
}

// Fumadocs retains results between visits. Editing then dismissing, or
// selecting a visible result, ends one search. Merely reopening does not.
export function createSearchVisit() {
	let edited = false;
	return {
		edit() {
			edited = true;
		},
		select(data: SearchResult, url: string) {
			edited = false;
			reportResults(data, url);
		},
		dismiss(data: SearchResult | undefined) {
			if (edited && data) {
				reportResults(data);
			}
			edited = false;
		},
	};
}
