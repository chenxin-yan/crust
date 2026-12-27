import { useHydrated } from "@tanstack/react-router";
import { T } from "gt-tanstack-start";
import { useState } from "react";

import { canTrack, track } from "@/lib/analytics";

function focusThanks(node: HTMLSpanElement | null) {
	node?.focus({ preventScroll: true });
}

export function Feedback({ page }: { page: string }) {
	const [voted, setVoted] = useState(false);
	const hydrated = useHydrated();
	if (!hydrated || !canTrack()) {
		return null;
	}
	function vote(helpful: boolean) {
		setVoted(true);
		track({ event: "docs_feedback", page, helpful });
	}
	const button =
		"rounded-lg border bg-fd-card px-3 py-2 hover:bg-fd-accent hover:text-fd-accent-foreground";
	return (
		<div aria-live="polite" className="flex flex-wrap items-center gap-2 border-t pt-5 text-sm">
			{voted ? (
				<span tabIndex={-1} ref={focusThanks}>
					<T>Thanks for your feedback!</T>
				</span>
			) : (
				<fieldset aria-labelledby="feedback-question" className="flex flex-wrap items-center gap-2">
					<span id="feedback-question" className="me-1">
						<T>Was this page helpful?</T>
					</span>
					<button className={button} type="button" onClick={() => vote(true)}>
						<T>Yes</T>
					</button>
					<button className={button} type="button" onClick={() => vote(false)}>
						<T>No</T>
					</button>
				</fieldset>
			)}
		</div>
	);
}
