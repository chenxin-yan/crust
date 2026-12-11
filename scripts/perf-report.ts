// Renders what the measurers compared as one report: the measurements that changed noticeably,
// then every measurement, folded. Each measurer's `compare` prints the areas it measured
// (`package-size-report.mjs`, `type-perf-report.ts`, `benchmarks/bench.mjs`).
// Usage: bun scripts/perf-report.ts [--failed <area title>]... <areas.json>...
import { appendFileSync, readFileSync } from "node:fs";

type Unit = "bytes" | "count" | "ms" | "ratio";

export interface Measurement {
	name: string;
	/** Heading of the table the row is listed under, within its area. */
	group?: string;
	unit: Unit;
	/** Absent when the base has no such measurement. */
	base?: number | undefined;
	/** Absent when the PR removes what the base measured, such as an entry point. */
	pr?: number | undefined;
	/** Of a time: whether the PR differed from the base in the same direction in every round. */
	steady?: boolean;
}

export interface ReportArea {
	/** Areas of one title, from any measurer, are reported as one. */
	title: string;
	/** Paragraphs above the area's tables: the method, and what the base could not give. */
	notes?: ReadonlyArray<string>;
	rows: ReadonlyArray<Measurement>;
}

const number = new Intl.NumberFormat("en-US");
const kb = (bytes: number) => `${(bytes / 1024).toFixed(2)} KB`;

// For each unit: the words for a rise and a fall, how a value and a difference are written, and
// the least difference from `base` that is a change. Sizes and counts are exact; the byte floor
// keeps a few bytes on a small entry from counting. A time wanders on a shared runner by more
// than most changes, so it must also be `steady`. Check-time scaling is a ratio of two single
// runs, and only its rise is a finding.
const units: Record<
	Unit,
	{
		words: readonly [string, string];
		show: (value: number) => string;
		difference: (size: number) => string;
		least: (base: number) => number;
	}
> = {
	bytes: {
		words: ["larger", "smaller"],
		show: kb,
		// Below 0.01 KB in bytes, not a misleading "0.00 KB".
		difference: (size) => (size < 5.12 ? `${size} B` : kb(size)),
		least: (base) => Math.max(100, base * 0.01),
	},
	count: {
		words: ["more", "fewer"],
		show: (value) => number.format(value),
		difference: (size) => number.format(size),
		least: (base) => base * 0.01,
	},
	ms: {
		words: ["slower", "faster"],
		show: (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)} ms`,
		difference: (size) => `${size.toFixed(1)} ms`,
		least: (base) => Math.max(0.3, base * 0.05),
	},
	ratio: {
		words: ["steeper", "flatter"],
		show: (value) => `${value.toFixed(2)}×`,
		difference: (size) => `${size.toFixed(2)}×`,
		least: (base) => base * 0.2,
	},
};

const rule =
	"A size counts as changed from 1% and 100 B, a count from 1%, a time from 0.3 ms and 5% when every round agrees, and check-time scaling from a rise of 20%.";

interface Row {
	cells: ReadonlyArray<string>;
	group: string | undefined;
	/** Whether both have the measurement, or which one lacks it. */
	compared: true | "new" | "removed";
	/** Set when the measurement changed noticeably. */
	change?: { worse: boolean; share: number; cells: ReadonlyArray<string> };
}

function row({ name, group, unit, base, pr, steady }: Measurement): Row {
	const { words, show, difference, least } = units[unit];
	if (pr === undefined) {
		const cells = [name, base === undefined ? "n/a" : show(base), "removed", ""];
		return { cells, group, compared: "removed" };
	}
	if (base === undefined) {
		return { cells: [name, "n/a", show(pr), ""], group, compared: "new" };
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
		size >= least(Math.abs(base)) &&
		(unit !== "ms" || steady === true) &&
		(unit !== "ratio" || by > 0);
	return {
		cells: [name, show(base), show(pr), delta],
		group,
		compared: true,
		...(changed && {
			change: {
				worse: by > 0,
				share,
				cells: [
					`${by > 0 ? "🔴" : "🟢"} ${name}`,
					show(base),
					show(pr),
					`**${delta}** ${words[by > 0 ? 0 : 1]}`,
				],
			},
		}),
	};
}

const table = (rows: ReadonlyArray<ReadonlyArray<string>>) =>
	["|  | base | PR | PR − base |", "| --- | ---: | ---: | --- |"]
		.concat(rows.map((cells) => `| ${cells.join(" | ")} |`))
		.join("\n");

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "🔴 1 regression, 🟢 2 improvements", or nothing when there is neither. */
function tally(rows: ReadonlyArray<Row>): string {
	const changes = rows.flatMap((entry) => entry.change ?? []);
	const worse = changes.filter((change) => change.worse).length;
	return [
		...(worse === 0 ? [] : [`🔴 ${counted(worse, "regression")}`]),
		...(worse === changes.length ? [] : [`🟢 ${counted(changes.length - worse, "improvement")}`]),
	].join(", ");
}

/**
 * The report for `areas`, and whether it is `quiet`: nothing changed noticeably, appeared,
 * went away or failed, so it is not worth a new comment. `failed` names the areas that could not be measured.
 */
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
	// Regressions first, each kind from the largest share of its base.
	const changes = rows
		.flatMap((entry) => entry.change ?? [])
		.toSorted((a, b) => Number(b.worse) - Number(a.worse) || b.share - a.share);
	// A measurement only one of them has was not compared, so it is not one that did not change.
	const alone =
		(lone === 0 ? "" : ` ${lone} more ${lone === 1 ? "has" : "have"} no base to compare with.`) +
		(gone === 0 ? "" : ` ${gone} of the base's ${gone === 1 ? "is" : "are"} removed.`);
	const headline =
		rows.length === 0
			? ""
			: compared === 0
				? `Nothing to compare: the base gave no measurements. The PR's ${lone} are below.`
				: changes.length === 0
					? `No noticeable change in ${counted(compared, "measurement")}.${alone}`
					: `**${tally(rows)}** in ${counted(compared, "measurement")}.${alone}\n\n${table(changes.map((change) => change.cells))}`;
	const folded = sections.map(({ title, notes, rows: own }) => {
		const groups = [...new Set(own.map((entry) => entry.group))];
		const summary = [counted(own.length, "measurement"), tally(own)].filter(Boolean).join(", ");
		return [
			`<details>\n<summary>${title}: ${summary}</summary>`,
			...notes,
			...groups.flatMap((group) => [
				...(group === undefined ? [] : [`#### ${group}`]),
				table(own.filter((entry) => entry.group === group).map((entry) => entry.cells)),
			]),
			"</details>",
		].join("\n\n");
	});
	return {
		markdown: [
			...(failed.length === 0
				? []
				: [`❌ **Could not measure: ${failed.join(", ")}.** The workflow run has the error.`]),
			...(headline === "" ? [] : [headline]),
			...folded,
			`<sub>${rule}</sub>`,
		].join("\n\n"),
		quiet: changes.length === 0 && failed.length === 0 && compared === rows.length,
	};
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
	const { markdown, quiet } = render(areas, failed);
	console.log(markdown);
	// For the workflow, which posts no new comment for a quiet report.
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `quiet=${quiet}\n`);
	}
}
