import { useHydrated } from "@tanstack/react-router";
import { T, useGT } from "gt-tanstack-start";
import { useState } from "react";

import { canTrack, track } from "@/lib/analytics";

function focusMessage(node: HTMLSpanElement | null) {
	node?.focus({ preventScroll: true });
}

export function Feedback({ page }: { page: string }) {
	const [step, setStep] = useState<"vote" | "reason" | "done">("vote");
	const t = useGT();
	const hydrated = useHydrated();
	if (!hydrated || !canTrack()) {
		return null;
	}
	function vote(helpful: boolean) {
		setStep(helpful ? "done" : "reason");
		track({ event: "docs_feedback", page, helpful });
	}
	const button =
		"rounded-lg border bg-fd-card px-3 py-2 hover:bg-fd-accent hover:text-fd-accent-foreground";
	const reasons = [
		["unclear", t`Unclear`],
		["missing", t`Missing details`],
		["incorrect", t`Incorrect`],
		["outdated", t`Out of date`],
	] as const;
	return (
		<div aria-live="polite">
			{step === "done" ? (
				<span tabIndex={-1} ref={focusMessage}>
					<T>Thanks for your feedback!</T>
				</span>
			) : step === "reason" ? (
				<fieldset aria-labelledby="feedback-reason" className="flex flex-wrap items-center gap-2">
					<span id="feedback-reason" tabIndex={-1} ref={focusMessage} className="w-full">
						<T>What could we improve? (optional)</T>
					</span>
					{reasons.map(([reason, label]) => (
						<button
							key={reason}
							className={button}
							type="button"
							onClick={() => {
								setStep("done");
								track({ event: "feedback_reason", page, reason });
							}}
						>
							{label}
						</button>
					))}
					<button type="button" className="px-3 py-2 underline" onClick={() => setStep("done")}>
						<T>Skip</T>
					</button>
				</fieldset>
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
