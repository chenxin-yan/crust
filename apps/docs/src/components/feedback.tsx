import { T } from "gt-tanstack-start";
import { useState } from "react";

import { track } from "@/lib/analytics";

export function Feedback({ page }: { page: string }) {
	const [voted, setVoted] = useState(false);
	function vote(helpful: boolean) {
		setVoted(true);
		track({ event: "docs_feedback", page, helpful });
	}
	const button =
		"rounded-lg border bg-fd-card px-3 py-2 hover:bg-fd-accent hover:text-fd-accent-foreground";
	return (
		<div aria-live="polite" className="flex flex-wrap items-center gap-2 border-t pt-5 text-sm">
			{voted ? (
				<T>Thanks for your feedback!</T>
			) : (
				<>
					<span className="me-1">
						<T>Was this page helpful?</T>
					</span>
					<button className={button} type="button" onClick={() => vote(true)}>
						<T>Yes</T>
					</button>
					<button className={button} type="button" onClick={() => vote(false)}>
						<T>No</T>
					</button>
				</>
			)}
		</div>
	);
}
