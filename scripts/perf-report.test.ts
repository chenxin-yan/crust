import { describe, expect, it } from "vite-plus/test";

import { render } from "./perf-report.ts";
import type { Measurement } from "./perf-report.ts";

const area = (title: string, ...rows: Array<Measurement>) => ({ title, rows });

describe("render", () => {
	it("is quiet when nothing changed noticeably, and still lists every measurement", () => {
		const { markdown, quiet } = render([
			area(
				"Bundle size",
				// 5%, but under 100 B.
				{ name: "small entry", unit: "bytes", base: 1000, pr: 1050 },
				// Over 100 B, but under 1%.
				{ name: "large entry", unit: "bytes", base: 50_000, pr: 50_200 },
			),
			area(
				"Startup time",
				// Not in the same direction in every round.
				{ name: "greet", unit: "ms", base: 3, pr: 4.5, steady: false },
				// Steady, but under 0.3 ms.
				{ name: "help", unit: "ms", base: 3.2, pr: 3.4, steady: true },
			),
			// A fall in check-time scaling is not a finding.
			area("Type performance", { name: "scaling", unit: "ratio", base: 2.3, pr: 1.5 }),
		]);
		expect(quiet).toBe(true);
		expect(markdown).toMatch(/^No noticeable change in 5 measurements\.\n/);
		expect(markdown).toContain("<summary>Bundle size: 2 measurements</summary>");
		expect(markdown).toContain("| small entry | 0.98 KB | 1.03 KB | +0.05 KB (+5.0%) |");
		expect(markdown).toContain("| greet | +3.0 ms | +4.5 ms | +1.5 ms (+50.0%) |");
	});

	it("lists what changed first, regressions before improvements and the largest share first", () => {
		const { markdown, quiet } = render([
			area(
				"Bundle size",
				{ name: "entry", unit: "bytes", base: 20_000, pr: 20_300 },
				{ name: "unchanged", unit: "bytes", base: 20_000, pr: 20_000 },
			),
			area("Type performance", { name: "instantiations", unit: "count", base: 10_000, pr: 9000 }),
			area(
				"Type performance",
				{ name: "scaling", unit: "ratio", base: 2.3, pr: 3.1 },
				{ name: "from nothing", unit: "count", base: 0, pr: 100 },
			),
			area("Startup time", { name: "greet", unit: "ms", base: 3, pr: 4.5, steady: true }),
		]);
		expect(quiet).toBe(false);
		expect(markdown.split("\n\n").slice(0, 2).join("\n")).toBe(
			[
				"**🔴 4 regressions, 🟢 1 improvement** in 6 measurements.",
				"|  | base | PR | PR − base |",
				"| --- | ---: | ---: | --- |",
				"| 🔴 from nothing | 0 | 100 | **+100** more |",
				"| 🔴 greet | +3.0 ms | +4.5 ms | **+1.5 ms (+50.0%)** slower |",
				"| 🔴 scaling | 2.30× | 3.10× | **+0.80× (+34.8%)** steeper |",
				"| 🔴 entry | 19.53 KB | 19.82 KB | **+0.29 KB (+1.5%)** larger |",
				"| 🟢 instantiations | 10,000 | 9,000 | **−1,000 (−10.0%)** fewer |",
			].join("\n"),
		);
		// Areas of one title are one section.
		expect(markdown).toContain(
			"<summary>Type performance: 3 measurements, 🔴 2 regressions, 🟢 1 improvement</summary>",
		);
		expect(markdown).toContain("| unchanged | 19.53 KB | 19.53 KB | ±0 |");
	});

	it("does not count a measurement the base lacks as one that did not change", () => {
		const alone: Measurement = { name: "new entry", unit: "bytes", pr: 2048 };
		const some = render([
			{
				title: "Bundle size",
				notes: ["How it was measured."],
				rows: [alone, { name: "entry", unit: "bytes", base: 2048, pr: 2048 }],
			},
		]);
		expect(some.markdown).toMatch(
			/^No noticeable change in 1 measurement\. 1 more has no base to compare with\.\n/,
		);
		expect(some.markdown).toContain("How it was measured.\n\n|  | base | PR | PR − base |");
		expect(some.markdown).toContain("| new entry | n/a | 2.00 KB |  |");
		expect(some.quiet).toBe(false);
		expect(render([area("Bundle size", alone)]).markdown).toMatch(
			/^Nothing to compare: the base gave no measurements\. The PR's 1 are below\.\n/,
		);
	});

	it("keeps the row of a measurement the PR removes, and is not quiet about it", () => {
		const { markdown, quiet } = render([
			area(
				"Bundle size",
				{ name: "entry", unit: "bytes", base: 2048, pr: 2048 },
				{ name: "removed entry", unit: "bytes", base: 2048 },
			),
		]);
		expect(quiet).toBe(false);
		expect(markdown).toMatch(
			/^No noticeable change in 1 measurement\. 1 of the base's is removed\.\n/,
		);
		expect(markdown).toContain("| removed entry | 2.00 KB | removed |  |");
	});

	it("names an area that could not be measured, which is never quiet", () => {
		const { markdown, quiet } = render(
			[area("Bundle size", { name: "entry", unit: "bytes", base: 2048, pr: 2048 })],
			["Type performance"],
		);
		expect(quiet).toBe(false);
		expect(markdown).toMatch(
			/^❌ \*\*Could not measure: Type performance\.\*\* The workflow run has the error\.\n\nNo noticeable change in 1 measurement\./,
		);
	});

	it("lists an area's rows under their group headings", () => {
		expect(
			render([
				area(
					"Bundle size",
					{ name: "a", group: "Entry points", unit: "bytes", base: 2048, pr: 2048 },
					{ name: "b", group: "Fixtures", unit: "bytes", base: 2048, pr: 2048 },
				),
			]).markdown,
		).toContain(
			"#### Fixtures\n\n|  | base | PR | PR − base |\n| --- | ---: | ---: | --- |\n| b |",
		);
	});
});
