// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { assert, expect, it, vi } from "vite-plus/test";

import { Benchmarks } from "../src/components/landing/Benchmarks";

vi.mock("gt-tanstack-start", () => ({
	T: ({ children }: { children: ReactNode }) => children,
	useGT: () => String.raw,
}));

it("ranks each metric by runtime using only plain greet bundles", async () => {
	const report = readFileSync(join(import.meta.dirname, "../../../benchmarks/results.md"), "utf8");
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	try {
		await act(async () => root.render(createElement(Benchmarks)));
		for (const [metric, column, unit] of [
			["startup", 0, "ms"],
			["size", 4, "kB"],
			["memory", 3, "MB"],
		] as const) {
			const input = container.querySelector<HTMLInputElement>(`input[value="${metric}"]`);
			assert(input);
			await act(async () => input.click());
			for (const runtime of ["Node.js", "Bun"]) {
				const tab = Array.from(container.querySelectorAll('[role="tab"]')).find(
					(element) => element.textContent === runtime,
				);
				assert(tab);
				await act(async () => {
					tab.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
				});
				expect(tab.getAttribute("aria-selected")).toBe("true");
				expect(input.checked).toBe(true);
				const table = report
					.split(`### ${runtime}, one bundled file: run a command`)[1]
					.split("###")[0];
				const rows = Array.from(container.querySelectorAll("dl > div"));
				expect(rows).toHaveLength(7);
				let previous = 0;
				for (const row of rows) {
					const value = Number.parseFloat(row.querySelector("dd")?.textContent ?? "");
					expect(value).toBeGreaterThanOrEqual(previous);
					previous = value;
				}
				const crust = table.match(/^\| \*\*crust\*\* \(.+?\) \| (.+) \|$/m)?.[1].split(" | ");
				expect(container.querySelector('[data-fixture="Crust"] dd')?.textContent).toBe(
					`${crust?.[column]} ${unit}`,
				);
				expect(container.querySelector('[data-fixture="parseArgs"]')).not.toBeNull();
			}
		}
	} finally {
		await act(async () => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	}
});
