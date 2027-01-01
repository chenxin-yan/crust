// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { CopyButton } from "../src/components/landing/CopyButton";
import { track } from "../src/lib/analytics";

vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("gt-tanstack-start", () => ({ useGT: () => String.raw }));

it("reports only successful copies and keeps the prompt out of telemetry", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const write = vi
		.spyOn(navigator.clipboard, "writeText")
		.mockRejectedValueOnce(new Error("denied"))
		.mockResolvedValue(undefined);
	const container = document.createElement("div");
	const root = createRoot(container);
	try {
		const text = "Private instructions";
		await act(async () => root.render(createElement(CopyButton, { text, placement: "prompt" })));
		expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Copy prompt");
		const click = async () => container.querySelector("button")?.click();
		await act(click);
		const dialog = container.querySelector("dialog");
		expect(dialog?.open).toBe(true);
		const field = dialog?.querySelector("textarea");
		expect(field?.value).toBe(text);
		expect(field?.readOnly).toBe(true);
		expect(field?.selectionEnd).toBe(text.length);
		await act(async () => dialog?.close());
		expect(track).not.toHaveBeenCalled();
		await act(click);
		expect(write).toHaveBeenLastCalledWith(text);
		expect(container.textContent).toBe("Copied");
		expect(track).toHaveBeenCalledExactlyOnceWith({ event: "agent_prompt_copy", page: "/" });

		await act(async () =>
			root.render(
				createElement(CopyButton, { text: "npm create crust@latest", placement: "hero" }),
			),
		);
		await act(click);
		expect(track).toHaveBeenLastCalledWith({
			event: "install_copy",
			manager: "npm",
			placement: "hero",
		});
	} finally {
		await act(async () => root.unmount());
		vi.unstubAllGlobals();
		write.mockRestore();
	}
});
