import { useStaticSearch } from "fumadocs-core/search/client";
import type { SearchResult } from "fumadocs-core/search/client";
import {
	SearchDialog,
	SearchDialogClose,
	SearchDialogContent,
	SearchDialogHeader,
	SearchDialogIcon,
	SearchDialogInput,
	SearchDialogList,
	SearchDialogOverlay,
} from "fumadocs-ui/components/dialog/search";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { useEffect, useRef } from "react";

import { track } from "@/lib/analytics";
import { useLocale } from "@/lib/layout.shared";
import { localizedPath, searchIndexPath } from "@/lib/locales";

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

export default function DocsSearchDialog(props: SharedProps) {
	const locale = useLocale();
	const search = useStaticSearch({ from: searchIndexPath(locale), locale });

	// The provider can also close the dialog with a hotkey. It keeps the last
	// results mounted, so only count searches edited or selected this time.
	const active = useRef(false);
	const { data, error, isLoading } = search;
	useEffect(() => {
		// Closing does not cancel a pending search. Wait for its results or error.
		if (!props.open && active.current && !isLoading) {
			active.current = false;
			if (data && !error) {
				reportResults(data);
			}
		}
	}, [props.open, data, error, isLoading]);

	return (
		<SearchDialog
			{...props}
			{...search}
			onSearchChange={(query) => {
				active.current = true;
				search.onSearchChange(query);
			}}
			onSelect={(item) => {
				// The visible list may still belong to the previous query.
				active.current = false;
				if (data && item.type !== "action") {
					reportResults(data, item.url);
				}
			}}
		>
			<SearchDialogOverlay />
			<SearchDialogContent>
				<SearchDialogHeader>
					<SearchDialogIcon />
					<SearchDialogInput />
					<SearchDialogClose />
				</SearchDialogHeader>
				<SearchDialogList />
			</SearchDialogContent>
		</SearchDialog>
	);
}
