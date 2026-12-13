import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { describe, expect, it } from "vite-plus/test";

import { defined } from "./helpers.ts";

// Every `.extend()` order of {noColor, help, version, didYouMean, a flag handler, a setup,
// a preRun gate, a postRun wrap} must produce the same bytes and exit code. Not every
// permutation: the fixture runs each rotation of the list and its reverse (every relative
// order of every pair and triple, and every extension in every position) for one argv in a
// single Bun process; TTY cases run under `script` so color detection sees a terminal
// (stdout and stderr then share the PTY).

const fixture = resolve(import.meta.dirname, "lifecycle-permutations-fixture.ts");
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

function distinct(runs: ReadonlyArray<Run>): Map<string, Array<string>> {
	const outputs = new Map<string, Array<string>>();
	for (const { order, output } of runs) {
		const orders = outputs.get(output) ?? [];
		orders.push(order);
		outputs.set(output, orders);
	}
	return outputs;
}

/** Each distinct output with one example order and how many orders produced it. */
function summarize(outputs: Map<string, Array<string>>) {
	return [...outputs].map(([output, orders]) => ({
		output,
		count: orders.length,
		example: orders[0],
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
		.map((part) => `'${part.replaceAll("'", String.raw`'\''`)}'`)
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

/** The fixture's order count: a rotation and its reverse per extension in a run's order. */
const orderCount = (runs: ReadonlyArray<Run>) =>
	2 * defined(runs[0], "a run").order.split(",").length;
const oneOutput = (count: number) => [
	{ output: expect.any(String), count, example: expect.any(String) },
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
			expect(summarize(distinct(stdout))).toEqual(oneOutput(orderCount(stdout)));
			expect(summarize(distinct(stderr))).toEqual(oneOutput(orderCount(stderr)));
			expect(defined(stderr[0], "a stderr run").output.includes("[gate] checked")).toBe(gate);
		},
		120_000,
	);

	it.skipIf(!script).each(ttyCases.map((argv) => ({ argv })))(
		"TTY $argv",
		({ argv }) => {
			const runs = runTty(argv);
			expect(summarize(distinct(runs))).toEqual(oneOutput(orderCount(runs)));
		},
		120_000,
	);
});
