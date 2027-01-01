// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, createElement } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { assert, expect, it, vi } from "vite-plus/test";

import { readBenchmarks } from "../benchmarks";
import { Benchmarks } from "../src/components/landing/Benchmarks";

vi.mock("gt-tanstack-start", () => ({
	T: ({ children }: { children: ReactNode }) => children,
	useGT: () => String.raw,
}));

const report = readFileSync(join(import.meta.dirname, "../../../benchmarks/results.md"), "utf8");
const names = ["Crust", "Commander", "yargs", "CAC", "oclif", "Clipanion"];
const header = report.split("\n").find((line) => line.startsWith("| Framework | Version |"));
assert(header);
const counts = Array.from(header.matchAll(/(\d+) commands/g), ([, count]) => Number(count));

it("rejects missing or invalid medians instead of using another variant, p90 or the loop", () => {
	const row = report.match(/^\| Crust \(\.defer\(\)\) .+$/m)?.[0];
	assert(row);
	for (const replacement of ["", row + "\n" + row, row.replace(/\d+\.\d+ \|$/, "0 |")]) {
		expect(() => readBenchmarks(report.replace(row, replacement))).toThrow(/complete|measurement/);
	}
	expect(() => readBenchmarks(report.replace(/\d+ commands \|/, "0 commands |"))).toThrow(
		/Invalid Node.js command counts/,
	);
	const different = header.replace(/\d+ commands \|\s*$/, `${Math.max(...counts) + 1} commands |`);
	expect(() => readBenchmarks(report.replace(header, different))).toThrow(
		/Mismatched command counts/,
	);
	expect(() => readBenchmarks(report.replace("bundle (kB)", "gzip (kB)"))).toThrow(/measurement/);
});

function timesFor(runtime: string, name: string) {
	const label = name === "Crust" ? "Crust (.defer())" : name;
	const table = report.split(`### ${runtime} · separate declarations`)[1].split("<details>")[0];
	const row = table.split("\n").find((line) => line.startsWith(`| ${label} |`));
	assert(row);
	return row.split("|").slice(3, -1).map(Number);
}

function smallRow(table: string, name: string) {
	const prefix =
		name === "Crust"
			? "**crust** ("
			: name === "parseArgs"
				? "no framework"
				: name.toLowerCase() + " ";
	const line = report
		.split(table)[1]
		.split("###")[0]
		.split("\n")
		.find((row) => row.startsWith("| " + prefix));
	assert(line);
	return line.split("|").map((cell) => cell.trim());
}

it("plots every size and shows exact timings for the selected framework on each runtime", async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	try {
		await act(async () => root.render(createElement(Benchmarks)));
		const scales: Array<number> = [];
		for (const runtime of ["Node.js", "Bun"]) {
			const tab = Array.from(container.querySelectorAll('[role="tab"]')).find(
				(element) => element.textContent === runtime,
			);
			assert(tab);
			await act(async () => {
				tab.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
			});
			expect(tab.getAttribute("aria-selected")).toBe("true");
			expect(container.querySelector("a")?.hash).toBe("#command-scaling");
			const buttons = container.querySelectorAll<HTMLButtonElement>(".scale-keys button");
			expect(buttons).toHaveLength(names.length);
			const axis = Array.from(container.querySelectorAll(".scale-lines > span"), (el) =>
				Number(el.textContent),
			);
			for (const name of names) {
				const times = timesFor(runtime, name);
				const button = Array.from(buttons).find((el) => el.dataset.series === name);
				assert(button);
				await act(async () => button.click());
				expect(button.getAttribute("aria-pressed")).toBe("true");
				expect(button.textContent).toContain(`${times.at(-1)?.toFixed(1)} ms`);
				const values = container.querySelectorAll(".scale-values dd");
				expect(Array.from(values, (el) => Number.parseFloat(el.textContent ?? ""))).toEqual(times);
				const markers = container.querySelectorAll(`g[data-series="${name}"] rect`);
				expect(markers).toHaveLength(counts.length);
				for (const [i, point] of Array.from(markers).entries()) {
					expect(Number.parseFloat(point.getAttribute("x") ?? "")).toBeCloseTo(
						(100 * counts[i]) / Math.max(...counts),
					);
					expect(Number.parseFloat(point.getAttribute("y") ?? "")).toBeCloseTo(
						100 - (100 * times[i]) / Math.max(...axis),
					);
				}
			}

			const small = container.querySelector<HTMLInputElement>('input[value="small"]');
			const scaling = container.querySelector<HTMLInputElement>('input[value="scaling"]');
			assert(small && scaling);
			await act(async () => small.click());
			expect(container.querySelector("a")?.hash).toBe("#startup-time");
			expect(container.querySelectorAll("tbody tr")).toHaveLength(names.length);
			expect(container.querySelector("tfoot th code")?.textContent).toBe("parseArgs");
			expect(container.querySelector(".scale-keys")?.closest("[inert]")).not.toBeNull();
			for (const name of [...names, "parseArgs"]) {
				const row = container.querySelector(`tr[data-series="${name}"]`);
				assert(row);
				const prefix = `### ${runtime}, one bundled file: `;
				const greet = smallRow(prefix + "run a command", name);
				const cells = Array.from(row.querySelectorAll("td"));
				expect(cells.map((cell) => cell.textContent)).toEqual([greet[2], greet[6]]);
				for (const [index, cell] of cells.entries()) {
					const fill = cell.querySelector<HTMLElement>(".metric-value > span > span");
					assert(fill);
					const width = Number.parseFloat(fill.style.width);
					expect(width).toBeGreaterThan(0);
					expect(width).toBeLessThanOrEqual(100);
					const perUnit = width / Number(cell.textContent);
					scales[index] ??= perUnit;
					expect(perUnit).toBeCloseTo(scales[index]);
				}
			}
			const headers = container.querySelectorAll<HTMLButtonElement>("thead button");
			for (const [column, reverse] of [
				[0, false],
				[1, false],
				[1, true],
				[0, false],
			] as const) {
				const button = headers[column];
				if (
					button.parentElement?.getAttribute("aria-sort") !== (reverse ? "descending" : "ascending")
				) {
					await act(async () => button.click());
				}
				expect(button.parentElement?.getAttribute("aria-sort")).toBe(
					reverse ? "descending" : "ascending",
				);
				const values = Array.from(container.querySelectorAll("tbody tr"), (row) =>
					Number(row.querySelectorAll("td")[column].textContent),
				);
				const sorted = values.slice();
				sorted.sort((a, b) => (reverse ? b - a : a - b));
				expect(values).toEqual(sorted);
			}
			await act(async () => scaling.click());
			expect(container.querySelector("table")?.closest("[inert]")).not.toBeNull();
			expect(container.querySelector('.scale-keys [aria-pressed="true"]')?.textContent).toContain(
				"Clipanion",
			);
		}
	} finally {
		await act(async () => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	}
});
