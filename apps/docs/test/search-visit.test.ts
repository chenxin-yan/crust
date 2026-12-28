import type { SearchResult } from "fumadocs-core/search/client";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { track } from "../src/lib/analytics";
import { createSearchVisit } from "../src/lib/search-visit";

vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));

beforeEach(() => {
	vi.mocked(track).mockClear();
});

const page = {
	type: "page" as const,
	content: "",
	hastContent: { type: "root" as const, children: [] },
};
const visible: SearchResult = {
	query: "private",
	items: [
		{ ...page, id: "a", url: "/es/docs" },
		{ ...page, type: "text", id: "b", url: "/es/docs#match" },
		{ ...page, id: "c", url: "/es/docs/quick-start" },
		{ ...page, type: "heading", id: "d", url: "/es/docs/quick-start#install" },
	],
};

it("selects a heading by page rank while the next query loads, without reporting the refreshed list", () => {
	const visit = createSearchVisit();
	visit.edit();
	visit.show(visible);
	visit.edit();
	visit.select(visible, "/es/docs/quick-start#install");
	visit.dismiss();
	expect(track).toHaveBeenCalledExactlyOnceWith({
		event: "search_completed",
		selected: true,
		result_count: 2,
		selected_position: 2,
		selected_page: "/docs/quick-start",
	});
});

it("counts a dismissal once even when the dialog reopens with the same results", () => {
	const visit = createSearchVisit();
	visit.edit();
	visit.show(visible);
	visit.edit(); // The reader clears the query before closing.
	visit.dismiss();
	visit.show(visible); // Reopen with the previous query, then clear it.
	visit.edit();
	visit.dismiss();
	expect(track).toHaveBeenCalledExactlyOnceWith({
		event: "search_completed",
		result_count: 2,
		selected: false,
	});
	visit.select(visible, "/es/docs");
	visit.dismiss();
	expect(track).toHaveBeenCalledTimes(2);
});

it("skips abandoned loads but counts an empty result set the reader saw", () => {
	const visit = createSearchVisit();
	visit.edit();
	visit.dismiss();
	expect(track).not.toHaveBeenCalled();
	visit.edit();
	visit.show({ query: "private", items: [] });
	visit.dismiss();
	expect(track).toHaveBeenCalledExactlyOnceWith({
		event: "search_completed",
		result_count: 0,
		selected: false,
	});
});
