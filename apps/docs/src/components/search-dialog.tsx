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

import { track } from "@/lib/analytics";
import { useLocale } from "@/lib/layout.shared";
import { searchIndexPath } from "@/lib/locales";

export default function DocsSearchDialog(props: SharedProps) {
	const locale = useLocale();
	const search = useStaticSearch({ from: searchIndexPath(locale), locale });

	return (
		<SearchDialog
			{...props}
			{...search}
			onOpenChange={(open) => {
				// One settled result set per close, never the query or each keystroke.
				if (!open && search.data && !search.error && !search.isLoading) {
					const count = search.data.items.length;
					track({
						event: "search_completed",
						results: count === 0 ? "none" : count === 1 ? "one" : "many",
					});
				}
				props.onOpenChange(open);
			}}
			onSelect={() => track({ event: "search_result_selected" })}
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
