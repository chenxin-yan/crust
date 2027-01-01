// Renders what the measurers compared as one report: the measurements that changed noticeably,
// then every measurement, folded. Each measurer's `compare` prints the areas it measured
// (`package-size-report.mjs`, `type-perf-report.ts`, `benchmarks/bench.mjs`).
// Usage: bun scripts/perf-report.ts [--failed <area title>]... <areas.json>...
import { readFileSync } from "node:fs";

type Unit = "bytes" | "rss" | "count" | "ms" | "duration" | "ratio";

export interface Measurement {
	name: string;
	/** Heading of the table the row is listed under, within its area. */
	group?: string;
	unit: Unit;
	/** Absent when the base has no such measurement. */
	base?: number | undefined;
	/** Absent when the PR removes what the base measured, such as an entry point. */
	pr?: number | undefined;
	/** Wall-time interquartile ranges (ms) and rounds agreeing with the overall direction. */
	timing?: { baseIqr?: number; prIqr: number; agreed?: number; rounds: number };
}

export interface ReportArea {
	/** Areas of one title, from any measurer, are reported as one. */
	title: string;
	/** Paragraphs above the area's tables: the method, and what the base could not give. */
	notes?: ReadonlyArray<string>;
	rows: ReadonlyArray<Measurement>;
}

const number = new Intl.NumberFormat("en-US");
const kb = (bytes: number) => `${(bytes / 1024).toFixed(2)} KiB`;
const mib = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(2)} MiB`;

const time = {
	words: ["slower", "faster"],
	difference: (size: number) => `${size.toFixed(1)} ms`,
	least: (base: number) => Math.max(0.3, base * 0.05),
} as const;

// For each unit: the words for a rise and a fall, how a value and a difference are written, and
// the least difference from `base` that is a change. Sizes and counts are exact; the byte floor
// keeps a few bytes on a small entry from counting. A time wanders on a shared runner by more
// than most changes, so every round must agree. Check-time scaling is a ratio of two single
// runs, and only its rise is a finding.
const units: Record<
	Unit,
	{
		words: readonly [string, string];
		show: (value: number) => string;
		difference: (size: number) => string;
		/** No threshold for informational measurements. */
		least: ((base: number) => number) | null;
	}
> = {
	bytes: {
		words: ["larger", "smaller"],
		show: kb,
		// Below 0.01 KiB in bytes, not a misleading "0.00 KiB".
		difference: (size) => (size < 5.12 ? `${size} B` : kb(size)),
		least: (base) => Math.max(100, base * 0.01),
	},
	rss: {
		words: ["higher", "lower"],
		show: mib,
		difference: mib,
		least: null,
	},
	count: {
		words: ["more", "fewer"],
		show: (value) => number.format(value),
		difference: (size) => number.format(size),
		least: (base) => base * 0.01,
	},
	ms: {
		...time,
		show: (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)} ms`,
	},
	duration: { ...time, show: time.difference },
	ratio: {
		words: ["steeper", "flatter"],
		show: (value) => `${value.toFixed(2)}×`,
		difference: (size) => `${size.toFixed(2)}×`,
		least: (base) => base * 0.2,
	},
};

interface TableRow {
	cells: readonly [name: string, base: string, pr: string, delta: string];
	spread?: string | undefined;
}

interface Change extends TableRow {
	worse: boolean;
	share: number;
	direction: string;
}

function priority(a: Change, b: Change) {
	return Number(b.worse) - Number(a.worse) || b.share - a.share;
}

interface Row extends TableRow {
	group: string | undefined;
	/** Whether both have the measurement, or which one lacks it. */
	compared: true | "new" | "removed";
	/** Set when the measurement changed noticeably. */
	change?: Change;
}

function row({ name, group, unit, base, pr, timing }: Measurement): Row {
	const { words, show, difference, least } = units[unit];
	if (pr === undefined) {
		const cells: TableRow["cells"] = [name, base === undefined ? "n/a" : show(base), "removed", ""];
		return { cells, group, compared: "removed" };
	}
	const spread = timing && `${timing.baseIqr?.toFixed(1) ?? "n/a"} / ${timing.prIqr.toFixed(1)} ms`;
	if (base === undefined) {
		return { cells: [name, "n/a", show(pr), ""], spread, group, compared: "new" };
	}
	const by = pr - base;
	const size = Math.abs(by);
	const share = base === 0 ? Infinity : size / Math.abs(base);
	// A difference that rounds to nothing is written as none.
	const delta =
		difference(size) === difference(0)
			? "±0"
			: `${by > 0 ? "+" : "−"}${difference(size)}${base === 0 ? "" : ` (${by > 0 ? "+" : "−"}${(share * 100).toFixed(1)}%)`}`;
	const changed =
		by !== 0 &&
		least !== null &&
		size >= least(Math.abs(base)) &&
		((unit !== "ms" && unit !== "duration") ||
			(timing !== undefined && timing.agreed === timing.rounds)) &&
		(unit !== "ratio" || by > 0);
	const evidence =
		timing?.agreed !== undefined && delta !== "±0"
			? `${spread} · ${timing.agreed}/${timing.rounds}`
			: spread;
	const direction = words[by > 0 ? 0 : 1];
	return {
		cells: [name, show(base), show(pr), delta],
		spread: evidence,
		group,
		compared: true,
		...(changed && {
			change: {
				worse: by > 0,
				share,
				direction: unit === "count" ? (by > 0 ? "increased" : "decreased") : direction,
				spread: evidence,
				cells: [
					unit === "ms" ? `${name} · overhead` : unit === "duration" ? `${name} · wall time` : name,
					show(base),
					show(pr),
					`**${delta}** ${direction}`,
				],
			},
		}),
	};
}

function table(rows: ReadonlyArray<TableRow>, label = "Metric") {
	const timing = rows.some((entry) => entry.spread !== undefined);
	return [
		`| ${label} | Base | PR | Change |${timing ? " IQR · rounds |" : ""}`,
		`| --- | ---: | ---: | --- |${timing ? " ---: |" : ""}`,
		...rows.map(
			({ cells, spread }) => `| ${cells.join(" | ")} |${timing ? ` ${spread ?? ""} |` : ""}`,
		),
	].join("\n");
}

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// The same code can affect many bundles. Show what callers pay alongside
// the whole export, even when only one of the three crossed a threshold.
const references = new Map([
	["`crustjs` cli fixture", "`crustjs` CLI fixture · Bun"],
	["`crust build` · gzip", "Benchmark CLI · Node.js"],
	["`crustjs`", "Full `crustjs` entry"],
]);

function highlights(
	sections: ReadonlyArray<{ title: string; rows: ReadonlyArray<Row> }>,
	complete: boolean,
) {
	const summary: Array<string> = [];
	const flagged: Array<Change> = [];
	const visible: Array<Change> = [];
	for (const { title, rows } of sections) {
		const changes = rows.flatMap(({ change }) => change ?? []).toSorted(priority);
		if (!changes.length) {
			continue;
		}
		const counts = new Map<string, number>();
		for (const change of changes) {
			counts.set(change.direction, (counts.get(change.direction) ?? 0) + 1);
		}
		if (
			complete &&
			title === "Bundle size" &&
			changes.length === 1 &&
			changes[0]?.cells[0] === "`crustjs`"
		) {
			summary.push(
				`**Only the full \`crustjs\` entry crossed the bundle size threshold** (${changes[0].direction}).`,
			);
		} else if (title === "Bundle size" && counts.size === 1) {
			const verb = counts.has("larger") ? "increased" : "decreased";
			summary.push(`**Bundle size ${verb} in ${counted(changes.length, "measurement")}.**`);
		} else {
			summary.push(
				`**${title}:** ${Array.from(counts, ([direction, n]) => `${n} ${direction}`).join(", ")}`,
			);
		}
		flagged.push(...changes);
		if (title === "Bundle size") {
			const anchors: Array<TableRow> = [];
			for (const [name, label] of references) {
				const entry = rows.find((r) => r.cells[0] === name);
				if (!entry) {
					continue;
				}
				const [, base, pr, delta] = entry.cells;
				anchors.push({ cells: [label, base, pr, entry.change ? `**${delta}**` : delta] });
			}
			if (anchors.length) {
				summary.push(table(anchors, "Bundle · gzip"));
			}
		}
		// One representative per direction when a category has many findings.
		const seen = new Set<string>();
		for (const change of changes) {
			if (changes.length > 3 && seen.has(change.direction)) {
				continue;
			}
			seen.add(change.direction);
			if (title !== "Bundle size" || !references.has(change.cells[0])) {
				visible.push(change);
			}
		}
	}
	if (visible.length) {
		summary.push(table(visible.toSorted(priority)));
	}
	return { summary, flagged: flagged.toSorted(priority) };
}

export function render(areas: ReadonlyArray<ReportArea>, failed: ReadonlyArray<string> = []) {
	const titles = [...new Set(areas.map((area) => area.title))];
	const sections = titles.map((title) => {
		const same = areas.filter((area) => area.title === title);
		return {
			title,
			notes: same.flatMap((area) => area.notes ?? []),
			rows: same.flatMap((area) => area.rows.map(row)),
		};
	});
	const rows = sections.flatMap((section) => section.rows);
	const count = (kind: Row["compared"]) => rows.filter((entry) => entry.compared === kind).length;
	const [compared, lone, gone] = [count(true), count("new"), count("removed")];
	const { summary, flagged } = highlights(sections, !failed.length && !lone && !gone);
	const headline = [
		!summary.length &&
			!failed.length &&
			(compared ? "No notable changes" : "No comparable measurements"),
		compared && `${compared} compared`,
		lone && `${lone} without a baseline`,
		gone && `${gone} removed`,
	]
		.filter(Boolean)
		.join(" · ");
	const folded = sections.map(({ title, notes, rows: own }) => {
		const groups = [...new Set(own.map((entry) => entry.group))];
		return [
			`<details>\n<summary>${title} (${own.length})</summary>`,
			...notes,
			...(own.some((entry) => entry.spread !== undefined)
				? [
						"IQR: spread of the middle 50% of wall times (base / PR). Rounds: how often the median moved in the same direction as the overall change.",
					]
				: []),
			...groups.flatMap((group) => [
				...(group === undefined ? [] : [`#### ${group}`]),
				table(own.filter((entry) => entry.group === group)),
			]),
			"</details>",
		].join("\n\n");
	});
	return [
		...(failed.length === 0
			? []
			: [`⚠️ **Incomplete report.** Could not measure: ${failed.join(", ")}.`]),
		...summary,
		...(headline ? [headline] : []),
		...(flagged.length > 3
			? [
					`<details>\n<summary>All ${flagged.length} flagged measurements</summary>\n\n${table(flagged)}\n\n</details>`,
				]
			: []),
		...(folded.length
			? [`<details>\n<summary>All measurements (${rows.length})</summary>`, ...folded, "</details>"]
			: []),
	].join("\n\n");
}

const isArea = (value: unknown): value is ReportArea =>
	typeof value === "object" &&
	value !== null &&
	"title" in value &&
	typeof value.title === "string" &&
	"rows" in value &&
	Array.isArray(value.rows);

if (import.meta.main) {
	const failed: Array<string> = [];
	const files: Array<string> = [];
	const args = process.argv.slice(2);
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (arg === "--failed") {
			failed.push(args[++index] ?? "");
		} else if (arg !== undefined) {
			files.push(arg);
		}
	}
	const areas = files.flatMap((file) => {
		// A measurer prints one area or several.
		const printed: unknown = JSON.parse(readFileSync(file, "utf8"));
		const list: Array<unknown> = Array.isArray(printed) ? printed : [printed];
		if (!list.every(isArea)) {
			throw new Error(`${file} does not hold report areas`);
		}
		return list;
	});
	console.log(render(areas, failed));
}
