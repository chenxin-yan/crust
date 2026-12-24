import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { shellQuote, which } from "@crustjs/utils/process";
import { describe, expect, it } from "vite-plus/test";

import { defined } from "../support/extensions.ts";

// Every `.extend()` order of {noColor, help, version, didYouMean, a flag handler, a setup,
// a preRun gate, a postRun wrap} must produce the same bytes and exit code. Not every
// permutation: the fixture runs each rotation of the list and its reverse (every relative
// order of every pair and triple, and every extension in every position) for one argv in a
// single Bun process; TTY cases run under `script` so color detection sees a terminal
// (stdout and stderr then share the PTY).

const fixture = resolve(import.meta.dirname, "../fixtures/extensions/lifecycle-permutations.ts");
const bunPath = which("bun");
// util-linux `script` syntax; BSD/macOS `script` takes different arguments.
const script = process.platform === "linux" ? which("script") : undefined;

interface Run {
	readonly order: string;
	readonly output: string;
}

/** Split one stream on the fixture's per-order markers. */
function splitRuns(stream: string): Array<Run> {
	const runs: Array<Run> = [];
	const pattern = /@@\d+ ([^@]+)@@\r?\n/g;
	let previous: { order: string; start: number } | undefined;
	for (const match of stream.matchAll(pattern)) {
		if (previous) {
			runs.push({ order: previous.order, output: stream.slice(previous.start, match.index) });
		}
		previous = {
			order: defined(match[1], "an order in the marker"),
			start: match.index + match[0].length,
		};
	}
	if (previous) {
		runs.push({ order: previous.order, output: stream.slice(previous.start) });
	}
	return runs;
}

function summarize(runs: ReadonlyArray<Run>) {
	return [...Map.groupBy(runs, (run) => run.output)].map(([output, group]) => ({
		output,
		count: group.length,
		orders: new Set(group.map((run) => run.order)).size,
		example: group[0]?.order,
	}));
}

function runPiped(argv: ReadonlyArray<string>) {
	const result = spawnSync(defined(bunPath, "bun on PATH"), [fixture, JSON.stringify(argv)], {
		encoding: "utf8",
		timeout: 120_000,
		maxBuffer: 256 * 1024 * 1024,
		env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined },
	});
	expect(result.status, result.stderr).toBe(0);
	return [splitRuns(result.stdout), splitRuns(result.stderr)] as const;
}

function runTty(argv: ReadonlyArray<string>) {
	const command = [defined(bunPath, "bun on PATH"), fixture, JSON.stringify(argv)]
		.map(shellQuote)
		.join(" ");
	const result = spawnSync(defined(script, "script on PATH"), ["-qec", command, "/dev/null"], {
		encoding: "utf8",
		timeout: 120_000,
		maxBuffer: 256 * 1024 * 1024,
		env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined, TERM: "xterm-256color" },
	});
	expect(result.status, result.stderr).toBe(0);
	// Both streams share the PTY, so each order's marker appears twice: keep every other split.
	return splitRuns(result.stdout).filter((_, index) => index % 2 === 1);
}

// Eight rotations and their reversals, not sixteen copies of the same order.
const oneOutput = [
	{ output: expect.any(String), count: 16, orders: 16, example: expect.any(String) },
];

// `gate`: whether the preRun gate runs, which it must exactly when the Command Action runs.
const pipedCases: ReadonlyArray<{ argv: ReadonlyArray<string>; gate: boolean }> = [
	{ argv: ["--help", "--version"], gate: false },
	{ argv: ["--version", "--help"], gate: false },
	{ argv: ["deploy", "--preview", "--help"], gate: false },
	{ argv: ["deploy", "--help", "--preview"], gate: false },
	{ argv: ["deploy", "--preview"], gate: false },
	{ argv: ["--color", "--help"], gate: false },
	{ argv: ["db", "migrat"], gate: false },
	{ argv: ["db"], gate: false },
	{ argv: ["deploy"], gate: true },
	{ argv: [], gate: true },
];

const ttyCases: ReadonlyArray<ReadonlyArray<string>> = [
	["--help", "--no-color"],
	["--no-color", "--help"],
	["--help"],
];

describe("Extension lifecycle is independent of .extend() order", () => {
	it.each(pipedCases)(
		"piped $argv",
		({ argv, gate }) => {
			const [stdout, stderr] = runPiped(argv);
			expect(summarize(stdout)).toEqual(oneOutput);
			expect(summarize(stderr)).toEqual(oneOutput);
			expect(defined(stderr[0], "a stderr run").output.includes("[gate] checked")).toBe(gate);
		},
		120_000,
	);

	it.skipIf(!script).each(ttyCases.map((argv) => ({ argv })))(
		"TTY $argv",
		({ argv }) => {
			expect(summarize(runTty(argv))).toEqual(oneOutput);
		},
		120_000,
	);
});
