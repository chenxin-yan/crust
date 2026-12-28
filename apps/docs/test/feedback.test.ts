// @vitest-environment happy-dom
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { Feedback } from "../src/components/feedback";
import { track } from "../src/lib/analytics";

vi.mock("gt-tanstack-start", () => ({
	T: ({ children }: { children: ReactNode }) => children,
	useGT: () => (strings: TemplateStringsArray) => strings[0],
}));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), canTrack: () => true }));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it.each(["Missing details", "Skip"])(
	"records one No vote, then %s, and moves focus",
	async (choice) => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		const click = async (label: string) => {
			const button = Array.from(container.querySelectorAll("button")).find(
				(item) => item.textContent === label,
			);
			if (!button) {
				throw new Error(`Missing button: ${label}`);
			}
			button.focus();
			await act(async () => button.click());
		};
		try {
			await act(async () => root.render(createElement(Feedback, { page: "/docs" })));
			await click("No");
			const vote = { event: "docs_feedback", page: "/docs", helpful: false };
			expect(track).toHaveBeenCalledExactlyOnceWith(vote);
			expect(document.activeElement?.id).toBe("feedback-reason");
			await click(choice);
			expect(document.activeElement?.textContent).toBe("Thanks for your feedback!");
			const reason = { event: "feedback_reason", page: "/docs", reason: "missing" };
			expect(vi.mocked(track).mock.calls).toEqual(
				choice === "Skip" ? [[vote]] : [[vote], [reason]],
			);
		} finally {
			await act(async () => root.unmount());
			container.remove();
		}
	},
);
