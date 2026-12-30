import { readFileSync } from "node:fs";

// Only the two plain-bundle tables belong on the landing page. See benchmarks/README.md
// for the peer selection. Strip versions, not arbitrary suffixes like "built with …".
const fixtures = new Map([
	["**crust**", "Crust"],
	["commander", "Commander"],
	["yargs", "yargs"],
	["cac", "CAC"],
	["citty", "Citty"],
	["oclif", "oclif"],
	["clipanion", "Clipanion"],
	["no framework (`node:util` parseArgs)", "parseArgs"],
]);

function timings(report: string, runtime: string) {
	const heading = `${runtime}, one bundled file: run a command (\`bench greet `;
	const section = report.split(/^### /m).find((part) => part.startsWith(heading));
	const lines = section?.split("\n").filter((line) => line.startsWith("|"));
	if (lines?.[0]?.split("|")[2]?.trim() !== "median (ms)") {
		throw new Error(`Missing ${runtime} greet medians in benchmarks/results.md`);
	}
	const rows = lines.slice(2).flatMap((line) => {
		const [, label, median] = line.split("|").map((cell) => cell.trim());
		const name = fixtures.get(label.replace(/ (?:\([a-f0-9]+\)|\d+\.\S+)$/, ""));
		return name ? [{ name, ms: Number(median) }] : [];
	});
	if (
		rows.length !== fixtures.size ||
		new Set(rows.map((row) => row.name)).size !== fixtures.size ||
		rows.some(({ ms }) => !Number.isFinite(ms) || ms <= 0)
	) {
		throw new Error(`Invalid or incomplete ${runtime} greet results in benchmarks/results.md`);
	}
	// startupReport already sorts each table by its own unrounded medians.
	return rows;
}

const report = readFileSync(new URL("../../benchmarks/results.md", import.meta.url), "utf8");
const run = /^- (\d{4}-\d{2}-\d{2}), (\d+) timed runs per command/m.exec(report);
if (!run) {
	throw new Error("Missing benchmark date or run count in benchmarks/results.md");
}

const runtimes = ["Node.js", "Bun"].map((runtime) => ({ runtime, rows: timings(report, runtime) }));
export const benchmarks = {
	date: run[1],
	runs: Number(run[2]),
	runtimes,
	// Keep a millisecond the same width when switching runtimes.
	max: Math.max(...runtimes.flatMap(({ rows }) => rows.map(({ ms }) => ms))),
};
