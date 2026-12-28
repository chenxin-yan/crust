// @vitest-environment happy-dom
import { FrameworkProvider } from "fumadocs-core/framework";
import { useStaticSearch } from "fumadocs-core/search/client";
import { SearchProvider } from "fumadocs-ui/contexts/search";
import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import DocsSearchDialog from "../src/components/search-dialog";
import { track } from "../src/lib/analytics";

vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("../src/lib/layout.shared", () => ({ useLocale: () => "en" }));
vi.mock("fumadocs-core/search/client", { spy: true });
// Hold the content mounted like Radix during the exit animation. Keep the
// provider, keyboard listener, result selection and navigation path real.
vi.mock(import("fumadocs-ui/components/dialog/search"), async (original) => ({
	...(await original()),
	SearchDialogContent: ({ children }: { children?: ReactNode }) =>
		createElement("div", null, children),
}));

async function press(key: string) {
	await act(async () => {
		window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key === "k" }));
	});
}

it("stops keyboard selection as soon as the dialog closes, even with retained results", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	const push = vi.fn();
	vi.mocked(useStaticSearch).mockReturnValue({
		search: "build",
		isLoading: false,
		onSearchChange: vi.fn(),
		data: {
			query: "build",
			items: [
				{
					type: "page",
					id: "page",
					url: "/docs",
					content: "Docs",
					hastContent: { type: "root", children: [] },
				},
			],
		},
	});
	const framework = {
		useRouter: () => ({ push, refresh: vi.fn() }),
		useParams: () => ({}),
		usePathname: () => "/",
		children: createElement(SearchProvider, { SearchDialog: DocsSearchDialog, preload: false }),
	};
	try {
		await act(async () => root.render(createElement(FrameworkProvider, framework)));
		await press("k");
		await press("k");
		await press("Enter");
		expect(push).not.toHaveBeenCalled();
		expect(track).not.toHaveBeenCalled();
		await press("k");
		await press("Enter");
		await press("Enter");
		expect(push).toHaveBeenCalledExactlyOnceWith("/docs");
		expect(track).toHaveBeenCalledExactlyOnceWith({
			event: "search_completed",
			selected: true,
			selected_page: "/docs",
			selected_position: 1,
			result_count: 1,
		});
	} finally {
		await act(async () => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	}
});
