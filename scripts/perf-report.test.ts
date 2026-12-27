import { describe, expect, it } from "vite-plus/test";

import { render } from "./perf-report.ts";
import type { Measurement } from "./perf-report.ts";

const timing = (agreed: number) => ({ baseIqr: 0.42, prIqr: 0.51, agreed, rounds: 10 });

const area = (title: string, ...rows: Array<Measurement>) => ({ title, rows });

describe("render", () => {
	it("lists every measurement when nothing changed noticeably", () => {
		const markdown = render([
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
				{ name: "greet", unit: "ms", base: 3, pr: 4.5, timing: timing(8) },
				// Steady, but under 0.3 ms.
				{ name: "help", unit: "ms", base: 3.2, pr: 3.4, timing: timing(10) },
			),
			// A fall in check-time scaling is not a finding.
			area("Type checking", { name: "scaling", unit: "ratio", base: 2.3, pr: 1.5 }),
		]);
		expect(markdown).toMatch(/^No notable changes · 5 compared\n/);
		expect(markdown).toContain("<summary>Bundle size (2)</summary>");
		expect(markdown).toContain("| small entry | 0.98 KB | 1.03 KB | +0.05 KB (+5.0%) |");
		expect(markdown).toContain("| greet | +3.0 ms | +4.5 ms | +1.5 ms (+50.0%) |");
	});

	it("lists what changed first, regressions before improvements and the largest share first", () => {
		const markdown = render([
			area(
				"Bundle size",
				{ name: "entry", unit: "bytes", base: 20_000, pr: 20_300 },
				{ name: "unchanged", unit: "bytes", base: 20_000, pr: 20_000 },
			),
			area("Type checking", { name: "instantiations", unit: "count", base: 10_000, pr: 9000 }),
			area(
				"Type checking",
				{ name: "scaling", unit: "ratio", base: 2.3, pr: 3.1 },
				{ name: "from nothing", unit: "count", base: 0, pr: 100 },
			),
			area("Startup time", { name: "greet", unit: "ms", base: 3, pr: 4.5, timing: timing(10) }),
		]);
		expect(markdown.split("\n\n").slice(0, 2).join("\n")).toBe(
			[
				"**🔴 4 regressions · 🟢 1 improvement** · 6 compared",
				"| Metric | Base | PR | Change |",
				"| --- | ---: | ---: | --- |",
				"| 🔴 from nothing | 0 | 100 | **+100** more |",
				"| 🔴 greet | +3.0 ms | +4.5 ms | **+1.5 ms (+50.0%)** slower |",
				"| 🔴 scaling | 2.30× | 3.10× | **+0.80× (+34.8%)** steeper |",
				"| 🔴 entry | 19.53 KB | 19.82 KB | **+0.29 KB (+1.5%)** larger |",
				"| 🟢 instantiations | 10,000 | 9,000 | **−1,000 (−10.0%)** fewer |",
			].join("\n"),
		);
		// Areas of one title are one section.
		expect(markdown).toContain("<summary>Type checking (3)</summary>");
		expect(markdown).toContain("| unchanged | 19.53 KB | 19.53 KB | ±0 |");
	});

	it("compares peak RSS in MiB without flagging even a large difference", () => {
		const markdown = render([
			area("Peak RSS", { name: "Bun", unit: "rss", base: 16_777_216, pr: 25_165_824 }),
		]);
		expect(markdown).toMatch(/^No notable changes · 1 compared\n/);
		expect(markdown).toContain("| Bun | 16.00 MiB | 24.00 MiB | +8.00 MiB (+50.0%) |");
	});

	it("reports wall time without a floor prefix and only highlights steady changes", () => {
		const markdown = render([
			area(
				"Build time",
				{ name: "validated", unit: "duration", base: 200, pr: 150, timing: timing(10) },
				{ name: "bundle", unit: "duration", base: 100, pr: 130, timing: timing(8) },
			),
		]);
		expect(markdown).toContain(
			"| 🟢 validated | 200.0 ms | 150.0 ms | **−50.0 ms (−25.0%)** faster |",
		);
		expect(markdown).not.toContain("🔴");
		expect(markdown).toContain("| bundle | 100.0 ms | 130.0 ms | +30.0 ms (+30.0%) |");
	});

	it("shows timing spread and agreement only in the folded table", () => {
		const markdown = render([
			area(
				"Startup time",
				{ name: "steady", unit: "ms", base: 2, pr: 3, timing: timing(10) },
				{ name: "noisy", unit: "ms", base: 2, pr: 4, timing: timing(8) },
				{ name: "tied", unit: "ms", base: 2, pr: 2, timing: timing(0) },
				{ name: "new", unit: "ms", pr: 3, timing: { prIqr: 0.51, rounds: 10 } },
			),
		]);
		const [summary, details] = markdown.split("<details>");
		expect(summary).toContain("🔴 steady");
		expect(summary).not.toMatch(/IQR|noisy|10\/10/);
		expect(details).toContain("| IQR · rounds |");
		expect(details).toContain("0.4 / 0.5 ms · 8/10");
		expect(details).toContain("±0 | 0.4 / 0.5 ms |");
		expect(details).toContain("n/a / 0.5 ms |");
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
		expect(some).toMatch(/^No notable changes · 1 compared · 1 without a baseline\n/);
		expect(some).toContain("How it was measured.\n\n| Metric | Base | PR | Change |");
		expect(some).toContain("| new entry | n/a | 2.00 KB |  |");
		expect(render([area("Bundle size", alone)])).toMatch(
			/^No comparable measurements · 1 without a baseline\n/,
		);
	});

	it("keeps the row of a measurement the PR removes", () => {
		const markdown = render([
			area(
				"Bundle size",
				{ name: "entry", unit: "bytes", base: 2048, pr: 2048 },
				{ name: "removed entry", unit: "bytes", base: 2048 },
			),
		]);
		expect(markdown).toMatch(/^No notable changes · 1 compared · 1 removed\n/);
		expect(markdown).toContain("| removed entry | 2.00 KB | removed |  |");
		expect(render([area("Bundle size", { name: "gone", unit: "bytes", base: 2048 })])).toMatch(
			/^No comparable measurements · 1 removed\n/,
		);
	});

	it("names an area that could not be measured", () => {
		const markdown = render(
			[area("Bundle size", { name: "entry", unit: "bytes", base: 2048, pr: 2048 })],
			["Type checking"],
		);
		expect(markdown).toMatch(
			/^❌ \*\*Could not measure: Type checking\*\*\n\nNo notable changes · 1 compared/,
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
			]),
		).toContain(
			"#### Fixtures\n\n| Metric | Base | PR | Change |\n| --- | ---: | ---: | --- |\n| b |",
		);
	});
});
