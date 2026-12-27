import { useStaticSearch } from "fumadocs-core/search/client";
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
import { searchIndexPath } from "@/lib/locales";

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
				const count = data.items.filter((item) => item.type === "page").length;
				track({
					event: "search_completed",
					results: count === 0 ? "none" : count === 1 ? "one" : "many",
				});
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
			onSelect={() => {
				active.current = true;
				track({ event: "search_result_selected" });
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
