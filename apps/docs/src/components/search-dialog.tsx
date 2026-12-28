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
import { useEffect, useState } from "react";

import { useLocale } from "@/lib/layout.shared";
import { searchIndexPath } from "@/lib/locales";
import { createSearchVisit } from "@/lib/search-visit";

export default function DocsSearchDialog(props: SharedProps) {
	const locale = useLocale();
	const search = useStaticSearch({ from: searchIndexPath(locale), locale });

	const [visit] = useState(createSearchVisit);
	const { data, error, isLoading } = search;
	useEffect(() => {
		// The provider can close the dialog with a hotkey. Never count
		// results that arrived while the dialog was closed.
		if (!props.open) {
			visit.dismiss();
		} else if (data && !error && !isLoading) {
			visit.show(data);
		}
	}, [props.open, data, error, isLoading, visit]);

	return (
		<SearchDialog
			{...props}
			{...search}
			onSearchChange={(query) => {
				visit.edit();
				search.onSearchChange(query);
			}}
			onSelect={(item) => {
				// The visible list may still belong to the previous query.
				if (data && item.type !== "action") {
					visit.select(data, item.url);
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
