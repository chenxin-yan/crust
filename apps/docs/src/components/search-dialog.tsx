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
import { Activity, useEffect, useState } from "react";

import { reportBrowserFault } from "@/lib/analytics";
import { ownSite } from "@/lib/faults";
import { useLocale } from "@/lib/layout.shared";
import { searchIndexPath } from "@/lib/locales";
import { createSearchVisit } from "@/lib/search-visit";

ownSite("docs_search", import.meta.url, DocsSearchDialog);

export default function DocsSearchDialog(props: SharedProps) {
	const locale = useLocale();
	const search = useStaticSearch({ from: searchIndexPath(locale), locale });

	const [visit] = useState(createSearchVisit);
	const { data, error, isLoading } = search;
	useEffect(() => {
		if (error) {
			reportBrowserFault(error);
		}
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
				{/* Stop the list's window key listener on close. Defer display:none
				    through the dialog's 300 ms fade so its height doesn't collapse. */}
				<Activity mode={props.open ? "visible" : "hidden"}>
					<SearchDialogList
						inert={!props.open}
						className="transition-[height,display] duration-[150ms,300ms] transition-discrete"
					/>
				</Activity>
			</SearchDialogContent>
		</SearchDialog>
	);
}
