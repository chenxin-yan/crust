import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Only the two plain-bundle tables belong on the landing page. See benchmarks/README.md
// for the peer selection. Strip versions, not arbitrary suffixes like "built with …".
const fixtures = new Map([
	["**crust**", "Crust"],
	["commander", "Commander"],
	["yargs", "yargs"],
	["cac", "CAC"],
	["oclif", "oclif"],
	["clipanion", "Clipanion"],
	["no framework (`node:util` parseArgs)", "parseArgs"],
]);

const cells = (line: string) => line.split("|").map((cell) => cell.trim());

function measurements(report: string, runtime: string) {
	const heading = `${runtime}, one bundled file: run a command (\`bench greet `;
	const section = report.split(/^### /m).find((part) => part.startsWith(heading));
	const [header, , ...lines] = section?.split("\n").filter((line) => line.startsWith("|")) ?? [];
	const columns = cells(header ?? "");
	const rows = lines.flatMap((line) => {
		const values = cells(line);
		const name = fixtures.get(values[1].replace(/ (?:\([a-f0-9]+(?:, modified)?\)|\d+\.\S+)$/, ""));
		if (!name) {
			return [];
		}
		const number = (column: string) => Number(values[columns.indexOf(column)]);
		return [
			{
				name,
				startup: number("median (ms)"),
				size: number("bundle (kB)"),
				memory: number("peak memory (MB)"),
			},
		];
	});
	if (
		rows.length !== fixtures.size ||
		new Set(rows.map((row) => row.name)).size !== fixtures.size ||
		rows.some(({ startup, size, memory }) =>
			[startup, size, memory].some((value) => !Number.isFinite(value) || value <= 0),
		)
	) {
		throw new Error(`Invalid or incomplete ${runtime} greet results in benchmarks/results.md`);
	}
	return rows;
}

const report = readFileSync(new URL("../../benchmarks/results.md", import.meta.url), "utf8");
const run = /^- (\d{4}-\d{2}-\d{2}), (\d+) timed runs per command/m.exec(report);
if (!run) {
	throw new Error("Missing benchmark date or run count in benchmarks/results.md");
}

// The deployed site follows the release commit, not the latest report on main.
const revision = spawnSync("git", ["rev-parse", "HEAD"], {
	cwd: import.meta.dirname,
	encoding: "utf8",
});

export const benchmarks = {
	ref: revision.status === 0 ? revision.stdout.trim() : "main",
	date: run[1],
	runs: Number(run[2]),
	runtimes: ["Node.js", "Bun"].map((runtime) => ({ runtime, rows: measurements(report, runtime) })),
};
