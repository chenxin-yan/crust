import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Match the declared configuration, never the fastest row. The small CLI uses
// direct declarations for every framework, plus a hand-written reference.
const frameworks = ["Crust", "Commander", "yargs", "CAC", "oclif", "Clipanion"] as const;

function table(report: string, title: string) {
	// Only the first table in each section: the collapsible details include
	// tables with identical headers for p90, memory and size.
	const section = report.split(/^### /m).find((part) => part.startsWith(title));
	const [header, , ...rows] = (section?.split("\n\n")[1] ?? "").split("\n").map((line) =>
		line
			.split("|")
			.slice(1, -1)
			.map((cell) => cell.trim()),
	);
	return {
		header,
		row(label: string) {
			const matches = rows.filter(([name]) => name === label);
			if (matches.length !== 1 || matches[0].length !== header.length) {
				throw new Error(`Expected one complete ${label} row in ${title}`);
			}
			return matches[0];
		},
	};
}

function measurement(cell: string) {
	const value = Number(cell);
	if (!Number.isFinite(value) || value <= 0) {
		throw new Error(`Invalid benchmark measurement: ${cell}`);
	}
	return value;
}

function readRuntime(report: string, runtime: string, commit: string) {
	const scaling = table(report, `${runtime} · separate declarations\n`);
	const counts = scaling.header.slice(2).map((cell) => Number(/^(\d+) commands$/.exec(cell)?.[1]));
	if (
		scaling.header[0] !== "Framework" ||
		scaling.header[1] !== "Version" ||
		counts.length < 2 ||
		counts.some((n, i) => !Number.isSafeInteger(n) || n <= (counts[i - 1] ?? 0))
	) {
		throw new Error(`Invalid ${runtime} command counts in benchmarks/results.md`);
	}
	const series = frameworks.map((name) => {
		const label = name === "Crust" ? "Crust (.defer())" : name;
		const [, version, ...times] = scaling.row(label);
		const smallLabel =
			name === "Crust" ? `**crust** (${commit})` : `${name.toLowerCase()} ${version}`;
		return { name, times: times.map(measurement), smallLabel };
	});

	const prefix = `${runtime}, one bundled file: `;
	const greet = table(report, prefix + "run a command (`bench greet ");
	const metrics = (label: string) => {
		const row = greet.row(label);
		return {
			greet: measurement(row[greet.header.indexOf("median (ms)")]),
			size: measurement(row[greet.header.indexOf("bundle (kB)")]),
		};
	};
	const small = series.map(({ name, smallLabel }) => ({
		name,
		...metrics(smallLabel),
	}));
	// Keep the hand-written reference separate from the framework ranking.
	const reference = metrics("no framework (`node:util` parseArgs)");
	return {
		runtime,
		counts,
		series: series.map(({ name, times }) => ({ name, times })),
		small,
		reference,
	};
}

export function readBenchmarks(source: string) {
	const report = source.replaceAll("\r\n", "\n");
	const run = /^- (\d{4}-\d{2}-\d{2}), ([1-9]\d*) timed runs per command/m.exec(report);
	const commit = /^- Crust: `([^`]+)`/m.exec(report)?.[1];
	if (!run || !commit) {
		throw new Error("Missing benchmark metadata in benchmarks/results.md");
	}
	const runtimes = ["Node.js", "Bun"].map((name) => readRuntime(report, name, commit));
	if (runtimes[0].counts.join() !== runtimes[1].counts.join()) {
		throw new Error("Mismatched command counts in benchmarks/results.md");
	}
	return { date: run[1], runs: Number(run[2]), runtimes };
}

// The deployed site follows the release commit, not the latest report on main.
const revision = spawnSync("git", ["rev-parse", "HEAD"], {
	cwd: import.meta.dirname,
	encoding: "utf8",
});

export const benchmarkReport = readFileSync(
	join(import.meta.dirname, "../../benchmarks/results.md"),
	"utf8",
);
export const benchmarks = {
	ref: revision.status === 0 ? revision.stdout.trim() : "main",
	...readBenchmarks(benchmarkReport),
};
