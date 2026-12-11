// Benchmarks one CLI written with Crust and with each alternative. README.md states the method.
// Usage: bun bench.mjs [size] [startup] [types]
//        bun bench.mjs compare <base> <head>
// Without a section it runs all three and writes results.md; with sections it prints them.
// `compare` measures Crust alone as two built checkouts of this repository have it and prints
// the difference. It installs nothing: not the other libraries, and not this workspace.
import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { cpus, release, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const root = import.meta.dirname;
const dist = join(root, "dist");
// What a user installs: the bundles and the packages `crust build` stages, with nothing else.
const shipped = join(dist, "shipped");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const comparing = process.argv[2] === "compare";
if (comparing && process.argv.length !== 5) {
	throw new Error("Usage: bun bench.mjs compare <base checkout> <head checkout>");
}
const sections = comparing ? [] : process.argv.slice(2);
const wanted = (section) => sections.length === 0 || sections.includes(section);
// The checkouts whose Crust is measured: this one, or the two `compare` is given.
const trees = comparing
	? [
			{ key: "base-", name: "base", root: resolve(process.argv[3]) },
			{ key: "pr-", name: "PR", root: resolve(process.argv[4]) },
		]
	: [{ key: "", name: "crust", root: join(root, "..") }];

// Each timed command runs `rounds` × `runsPerRound` times. Every round runs all commands in a
// new random order, so load and frequency drift land on every library alike.
const rounds = Number(process.env.BENCH_ROUNDS ?? 5);
if (!Number.isInteger(rounds) || rounds < 1) {
	throw new Error("BENCH_ROUNDS must be a whole number of at least 1.");
}
const runsPerRound = Number(process.env.BENCH_RUNS ?? 20);
if (!Number.isInteger(runsPerRound) || runsPerRound < 1) {
	throw new Error("BENCH_RUNS must be a whole number of at least 1.");
}

// `id` names the fixture `src/<id>.ts`; `packages` is what the fixture imports. In `compare`
// the fixtures are the Crust one, once for each checkout.
let libraries = comparing
	? trees.map((tree) => ({ id: `${tree.key}crust`, packages: [], tree }))
	: allLibraries();
function allLibraries() {
	return [
		{ id: "parseargs", packages: [] },
		{ id: "crust", packages: ["@crustjs/core", "@crustjs/extensions"], tree: trees[0] },
		{ id: "commander", packages: ["commander"] },
		{ id: "argparse", packages: ["argparse"] },
		{ id: "yargs", packages: ["yargs"] },
		{ id: "cac", packages: ["cac"] },
		{ id: "citty", packages: ["citty"] },
		{ id: "brocli", packages: ["@drizzle-team/brocli"] },
		{ id: "oclif", packages: ["@oclif/core"] },
		{ id: "sade", packages: ["sade"] },
		{ id: "clipanion", packages: ["clipanion", "typanion"] },
		{ id: "stricli", packages: ["@stricli/core"] },
		{ id: "optique", packages: ["@optique/core", "@optique/run"] },
		{ id: "cleye", packages: ["cleye"] },
		{ id: "incur", packages: ["incur"] },
		{ id: "gunshi", packages: ["gunshi"] },
	];
}
// In `compare` each checkout's fixture is a copy that resolves `@crustjs/*` to that checkout.
const stageDir = (library) => join(dist, "stage", library.id);
const entry = (library) =>
	comparing ? join(stageDir(library), "crust.ts") : join(root, "src", `${library.id}.ts`);

// The last commit that changed Crust's packages: the source the numbers are for. A shallow
// clone may not hold it, and then the commit checked out names the source.
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const crustCommit =
	(git("log", "-1", "--format=%h", "--", "../packages") || git("rev-parse", "--short", "HEAD")) +
	(execFileSync("git", ["status", "--porcelain", "--", "../packages"], {
		cwd: root,
		encoding: "utf8",
	}) === ""
		? ""
		: ", modified");

function label(library) {
	if (comparing) {
		return `${library.tree.name}, plain bundle`;
	}
	if (library.id === "parseargs") {
		return "no framework (`node:util` parseArgs)";
	}
	if (library.id === "crust") {
		return `**crust** (${crustCommit})`;
	}
	return `${library.id} ${manifest.dependencies[library.packages[0]]}`;
}
// The runtime packages `crust build` stages, for each checkout; `id` names the directory one is
// built in.
let crustBuilds = trees.flatMap((tree) =>
	[
		{ kind: "node", runtime: "node", flags: [], title: "`crust build`" },
		{ kind: "bun", runtime: "bun", flags: [], title: "`crust build`" },
		// Off by default for a Bun package: only the Bun version that built it reads the bytecode.
		{
			kind: "bun-bytecode",
			runtime: "bun",
			flags: ["--bytecode"],
			title: "`crust build --bytecode`",
		},
	].map((build) => ({
		...build,
		tree,
		id: `${tree.key}${build.kind}`,
		label: comparing ? `${tree.name}, ${build.title}` : `**crust**, built with ${build.title}`,
	})),
);
// A version manager's shim for `node` or `bun` would add its own startup to every run.
const executables = {
	node: execFileSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).trim(),
	bun: process.execPath,
};
const floorLabel = "runtime floor (empty script)";

/** What every fixture must print before anything is measured. */
const cases = [
	{
		args: ["greet", "World", "-g", "Hi", "--times", "2", "--shout"],
		stdout: "HI, WORLD!\nHI, WORLD!\n",
	},
	{ args: ["greet", "World"], stdout: "Hello, World!\n" },
	{
		args: ["greet", "World", "--greeting", "Yo", "-t", "2", "-s"],
		stdout: "YO, WORLD!\nYO, WORLD!\n",
	},
	{ args: ["add", "2", "40"], stdout: "42\n" },
	{ args: ["add", "1.5", "2.5"], stdout: "4\n" },
	{ args: ["init"], stdout: "init . template=default force=false\n" },
	{
		args: ["init", "app", "--template", "lib", "-f"],
		stdout: "init app template=lib force=true\n",
	},
	{ args: ["init", "app", "--force"], stdout: "init app template=default force=true\n" },
	{ args: ["--version"], includes: ["1.2.3"] },
	{ args: ["--help"], includes: ["greet", "add", "init"] },
	{ args: ["greet", "--help"], includes: ["greeting", "times", "shout"] },
];

const scenarios = [
	{ title: "run a command (`bench greet World -g Hi --times 2 --shout`)", args: cases[0].args },
	{ title: "`bench --help`", args: ["--help"] },
];

const modes = [
	{
		title: "Node.js, one bundled file",
		short: "Node.js",
		runtime: "node",
		dir: join(shipped, "node"),
		crustBuilds: ["node"],
	},
	{
		title: "Node.js, one bundled file, compile cache on (`NODE_COMPILE_CACHE`)",
		short: "Node.js with `NODE_COMPILE_CACHE`",
		runtime: "node",
		dir: join(shipped, "node"),
		crustBuilds: ["node"],
		env: { NODE_COMPILE_CACHE: join(shipped, "cache", "node-compile-cache") },
	},
	{
		title: "Bun, one bundled file",
		short: "Bun",
		runtime: "bun",
		dir: join(shipped, "bun"),
		crustBuilds: comparing ? ["bun", "bun-bytecode"] : ["bun"],
	},
	// Left out of `compare`: every row there is Crust's, and it ships bundled.
	...(comparing
		? []
		: [
				{
					// A table of its own: no other row here has bytecode, so it is not ranked among them.
					title: "Bun, Crust alone with `crust build --bytecode`",
					runtime: "bun",
					crustBuilds: ["bun", "bun-bytecode"],
				},
				{
					title: "Node.js, not bundled (dependencies loaded from `node_modules`)",
					runtime: "node",
					// Inside the workspace, whose node_modules it loads the libraries from.
					dir: join(dist, "unbundled"),
					crustBuilds: [],
				},
			]),
];

const crustBuildDir = (id) => join(dist, "crust-build", id);
const crustBuildBin = (id) => join(shipped, "crust-build", id, "bin");

// The Crust fixture in `dir`, importing `@crustjs/*` from `tree`'s packages.
function stage(dir, tree) {
	mkdirSync(join(dir, "node_modules", "@crustjs"), { recursive: true });
	for (const name of ["crust.ts", "actions.ts"]) {
		cpSync(join(root, "src", name), join(dir, name));
	}
	for (const name of readdirSync(join(tree.root, "packages"))) {
		symlinkSync(join(tree.root, "packages", name), join(dir, "node_modules", "@crustjs", name));
	}
}

async function build() {
	rmSync(dist, { recursive: true, force: true });
	mkdirSync(join(shipped, "cache"), { recursive: true });
	writeFileSync(join(shipped, "floor.mjs"), "");
	// One build per fixture: built together, Bun gives every output the CommonJS helpers and the
	// `createRequire` call that only some of them need.
	for (const library of libraries) {
		if (comparing) {
			stage(stageDir(library), library.tree);
		}
		const source = {
			entrypoints: [entry(library)],
			root: dirname(entry(library)),
			format: "esm",
			naming: `${library.id}.mjs`,
		};
		for (const target of ["node", "bun"]) {
			await Bun.build({
				...source,
				outdir: join(shipped, target),
				target,
				minify: true,
				define: {
					// How Crust's docs tell a CLI bundled without `crust build` to drop its from-source
					// definition checks; no other library reads it.
					__CRUST_BUILT__: "true",
					// Bun writes "development" into a bundle otherwise, and oclif then looks for a
					// TypeScript loader on every start.
					"process.env.NODE_ENV": '"production"',
				},
			});
		}
		if (!comparing) {
			await Bun.build({
				...source,
				outdir: join(dist, "unbundled"),
				target: "node",
				packages: "external",
			});
		}
	}
	for (const { id, runtime, flags, tree } of crustBuilds) {
		const project = crustBuildDir(id);
		if (comparing) {
			stage(join(project, "src"), tree);
		} else {
			mkdirSync(join(project, "src"), { recursive: true });
			cpSync(join(root, "src", "crust.ts"), join(project, "src", "crust.ts"));
			cpSync(join(root, "src", "actions.ts"), join(project, "src", "actions.ts"));
		}
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({
				name: "bench",
				version: "1.2.3",
				private: true,
				type: "module",
				bin: { bench: "src/crust.ts" },
				crust: { runtime, artifact: "package" },
			}),
		);
		// The fixtures are type-checked once, in the types section.
		execFileSync(
			executables.bun,
			[join(tree.root, "packages", "crust", "src", "cli.ts"), "build", "--no-typecheck", ...flags],
			{ cwd: project, stdio: ["ignore", "ignore", "inherit"] },
		);
		cpSync(join(project, ".crust", "root"), join(shipped, "crust-build", id), { recursive: true });
	}
}

function targets(mode) {
	const all = [
		{ label: floorLabel, file: join(shipped, "floor.mjs"), fixture: false },
		...(mode.dir === undefined ? [] : libraries).map((library) => ({
			label: label(library),
			file: join(mode.dir, `${library.id}.mjs`),
			fixture: true,
			tree: library.tree,
			kind: "plain",
		})),
	];
	for (const built of crustBuilds.filter((entry) => mode.crustBuilds.includes(entry.kind))) {
		all.push({
			label: built.label,
			file: join(crustBuildBin(built.id), "bench.js"),
			fixture: true,
			tree: built.tree,
			kind: built.kind,
		});
	}
	return all;
}

function environment(mode) {
	const env = {
		...process.env,
		// What the CLIs keep (Crust's code cache, oclif's cache, data and config) stays out of
		// the user's own, and the user's stays out of the measurement.
		XDG_CACHE_HOME: join(shipped, "cache"),
		XDG_DATA_HOME: join(shipped, "data"),
		XDG_CONFIG_HOME: join(shipped, "config"),
		// Where Windows keeps all three.
		LOCALAPPDATA: join(shipped, "cache"),
	};
	// The caller's settings must not decide what a table measures.
	for (const name of [
		"NODE_COMPILE_CACHE",
		"NODE_DISABLE_COMPILE_CACHE",
		"NODE_ENV",
		"NODE_OPTIONS",
	]) {
		delete env[name];
	}
	return { ...env, ...mode.env };
}

function verify() {
	// What ships is checked from a copy outside the workspace, where neither its package.json nor
	// its node_modules can stand in for something a bundle lacks. It is timed in place: Bun reads
	// the listing of every directory above a script, and the system's temporary directory is large.
	const outside = mkdtempSync(join(tmpdir(), "crust-benchmark-"));
	try {
		cpSync(shipped, outside, { recursive: true });
		for (const mode of modes) {
			for (const target of targets(mode).filter((entry) => entry.fixture)) {
				const copied = target.file.startsWith(shipped);
				const file = copied ? join(outside, relative(shipped, target.file)) : target.file;
				for (const expected of cases) {
					const result = spawnSync(executables[mode.runtime], [file, ...expected.args], {
						encoding: "utf8",
						env: environment(mode),
						// Not the workspace either: a file a CLI reads by a relative path is not there.
						cwd: copied ? outside : root,
					});
					const matches =
						result.status === 0 &&
						(expected.stdout === undefined || result.stdout === expected.stdout) &&
						(expected.includes ?? []).every((text) => result.stdout.includes(text));
					if (!matches) {
						throw new Error(
							`${target.label} (${mode.title}) failed \`bench ${expected.args.join(" ")}\`: exit ${result.status}\n${result.stdout}${result.stderr}`,
						);
					}
				}
			}
		}
	} finally {
		rmSync(outside, { recursive: true, force: true });
	}
}

// Interpolates between the two nearest values, so the median of an even count is their mean.
function quantile(values, q) {
	const sorted = values.toSorted((a, b) => a - b);
	const position = (sorted.length - 1) * q;
	const low = Math.floor(position);
	const high = Math.ceil(position);
	return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}
const median = (values) => quantile(values, 0.5);

function table(headers, rows) {
	return [headers, headers.map((_, index) => (index === 0 ? "---" : "---:")), ...rows]
		.map((row) => `| ${row.join(" | ")} |`)
		.join("\n");
}

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const ms = (value) => value.toFixed(1);

// One entry for each mode and scenario, with a row for each command timed.
function startup() {
	const tables = [];
	for (const mode of modes) {
		const all = targets(mode);
		for (const scenario of scenarios) {
			// Each table starts from empty caches, which its own warm-up runs fill: what a cache
			// holds comes from the command the table times and from no other table or check.
			for (const kept of ["cache", "data", "config"]) {
				rmSync(join(shipped, kept), { recursive: true, force: true });
			}
			const samples = all.map(() => ({ times: [], rss: [], rounds: [] }));
			for (let round = 0; round < rounds; round++) {
				const order = all.map((_, index) => index);
				for (let last = order.length - 1; last > 0; last--) {
					const pick = Math.floor(Math.random() * (last + 1));
					[order[last], order[pick]] = [order[pick], order[last]];
				}
				const output = join(dist, "hyperfine.json");
				execFileSync(
					"hyperfine",
					[
						"--shell=none",
						"--warmup=3",
						`--runs=${runsPerRound}`,
						`--export-json=${output}`,
						// hyperfine splits a command as a shell would.
						...order.map((index) =>
							[executables[mode.runtime], all[index].file, ...scenario.args]
								.map((word) => `'${word.replaceAll("'", "'\\''")}'`)
								.join(" "),
						),
					],
					{ env: environment(mode), stdio: ["ignore", "ignore", "inherit"] },
				);
				const { results } = JSON.parse(readFileSync(output, "utf8"));
				for (const [position, index] of order.entries()) {
					const times = results[position].measurements.map(
						(measurement) => measurement.time_wall_clock.value * 1000,
					);
					samples[index].times.push(...times);
					samples[index].rounds.push(median(times));
					for (const measurement of results[position].measurements) {
						samples[index].rss.push(measurement.memory_peak_resident.value);
					}
				}
			}
			const floor = median(samples[0].times);
			tables.push({
				mode,
				scenario,
				rows: all.map((target, index) => ({
					...target,
					median: median(samples[index].times),
					overFloor: median(samples[index].times) - floor,
					rounds: samples[index].rounds,
					p90: quantile(samples[index].times, 0.9),
					peak: Math.max(...samples[index].rss),
				})),
			});
		}
	}
	return tables;
}

const signed = (value, digits = 1) => `${value < 0 ? "" : "+"}${value.toFixed(digits)}`;

function startupReport(tables) {
	return tables
		.map(
			({ mode, scenario, rows }) =>
				`### ${mode.title}: ${scenario.title}\n\n${table(
					["", "median (ms)", "over floor (ms)", "p90 (ms)", "peak memory (MB)"],
					rows
						.toSorted((a, b) => a.median - b.median)
						.map((row) => [
							row.label,
							ms(row.median),
							row.fixture ? signed(row.overFloor) : "",
							ms(row.p90),
							(row.peak / 1e6).toFixed(0),
						]),
				)}\n\n`,
		)
		.join("");
}

// A row for each bundle, and for the packages `crust build` stages: every file one ships for the
// command, which is a launcher and a bundle, and with bytecode the bundle in both forms and its
// bytecode.
function size() {
	const rows = libraries.map((library) => {
		const code = readFileSync(join(shipped, "node", `${library.id}.mjs`));
		return {
			label: label(library),
			tree: library.tree,
			kind: "plain",
			minified: code.length,
			gzip: gzipSync(code).length,
		};
	});
	const sized = comparing ? ["node"] : ["node", "bun-bytecode"];
	for (const built of crustBuilds.filter((entry) => sized.includes(entry.kind))) {
		const files = readdirSync(crustBuildBin(built.id)).map((file) =>
			readFileSync(join(crustBuildBin(built.id), file)),
		);
		rows.push({
			label: built.kind === "node" ? built.label : `${built.label} (Bun)`,
			tree: built.tree,
			kind: built.kind,
			minified: files.reduce((sum, code) => sum + code.length, 0),
			gzip: files.reduce((sum, code) => sum + gzipSync(code).length, 0),
		});
	}
	return rows;
}

// `compare` runs outside an installed workspace, so it checks with the head checkout's compiler.
const tsc = comparing
	? join(trees[1].root, "node_modules", ".bin", "tsc")
	: join(root, "node_modules", ".bin", "tsc");

// What tsc said when the base, which built and ran the fixture, did not type-check it.
let baseTypeFailure;

function types() {
	return libraries.flatMap((library) => {
		const project = join(dist, "types", library.id);
		mkdirSync(project, { recursive: true });
		writeFileSync(
			join(project, "tsconfig.json"),
			JSON.stringify({ extends: join(root, "tsconfig.json"), include: [entry(library)] }),
		);
		// A fixture with a type error fails here: tsc exits non-zero. The counts are exact, so
		// `compare`, which reports no times, checks once.
		let runs;
		try {
			runs = Array.from({ length: comparing ? 1 : 10 }, () =>
				execFileSync(tsc, ["-p", project, "--extendedDiagnostics"], {
					encoding: "utf8",
					stdio: ["ignore", "pipe", "inherit"],
				}),
			);
		} catch (error) {
			// As with a base that cannot run the fixture: it is left out, and the PR is still counted.
			if (!comparing || library.tree !== trees[0]) {
				throw error;
			}
			baseTypeFailure = String(error.stdout ?? error.message)
				.trim()
				.split("\n")[0];
			return [];
		}
		const read = (output, name) =>
			Number(output.match(new RegExp(`^${name}:\\s+([\\d.]+)`, "m"))[1]);
		return [
			{
				label: label(library),
				tree: library.tree,
				instantiations: read(runs[0], "Instantiations"),
				types: read(runs[0], "Types"),
				check: median(runs.map((output) => read(output, "Check time") * 1000)),
				total: median(runs.map((output) => read(output, "Total time") * 1000)),
			},
		];
	});
}

const version = (command, args = ["--version"]) =>
	execFileSync(command, args, { encoding: "utf8" }).trim();

// What `compare` shows as a change. A size or a count is exact, so one of 1% is a change. A time
// is not: two runs of the same code differ by more than most changes on a shared runner, so the PR
// must differ from the base the same way in every round, and by this much of the base's time.
const noticeable = { exact: 0.01, milliseconds: 0.3, time: 0.05 };

// Everything measured in both checkouts: the changes worth showing, then all of it folded away.
function comparison(startupTables, sizeRows, typeRows) {
	const [base, pr] = trees;
	const pair = (rows, same) => [
		rows.find((row) => row.tree === base && same(row)),
		rows.find((row) => row.tree === pr && same(row)),
	];
	const builds = { plain: "plain bundle", node: "`crust build`", bun: "`crust build`" };
	builds["bun-bytecode"] = "`crust build --bytecode`";
	const percent = (before, after) =>
		before === 0 ? "" : ` (${signed(((after - before) / Math.abs(before)) * 100, 0)}%)`;
	const amount = (value, unit) =>
		`${value < 0 ? "-" : "+"}${unit === " ms" ? Math.abs(value).toFixed(1) : Math.abs(value).toLocaleString("en-US")}${unit}`;
	// `worse` and `better` name a rise and a fall; `changed` says whether to show the row.
	const row = (name, before, after, unit, [worse, better], changed) => {
		const show = (value) =>
			unit === " ms" ? `${signed(value)} ms` : `${value.toLocaleString("en-US")}${unit}`;
		const difference = before === undefined ? undefined : after - before;
		const delta =
			difference === undefined ? "" : `${amount(difference, unit)}${percent(before, after)}`;
		return {
			name,
			cells: [name, before === undefined ? "n/a" : show(before), show(after), delta],
			compared: difference !== undefined,
			change:
				difference === undefined || !changed(difference)
					? undefined
					: {
							worse: difference > 0,
							share: Math.abs(difference / before),
							cells: [
								`${difference > 0 ? "🔴" : "🟢"} ${name}`,
								show(before),
								show(after),
								`**${delta}** ${difference > 0 ? worse : better}`,
							],
						},
		};
	};
	const exactly = (before) => (difference) =>
		Math.abs(difference) >= Math.abs(before) * noticeable.exact;
	const timed = startupTables.flatMap(({ mode, scenario, rows }) =>
		Object.keys(builds).flatMap((kind) => {
			const [before, after] = pair(rows, (entry) => entry.kind === kind);
			if (after === undefined) {
				return [];
			}
			const rounds = before?.rounds.map((value, index) => after.rounds[index] - value) ?? [];
			return [
				row(
					`${mode.short}, \`${scenario.args[0]}\`, ${builds[kind]}`,
					before?.overFloor,
					after.overFloor,
					" ms",
					["slower", "faster"],
					(difference) =>
						rounds.every((round) => round * difference > 0) &&
						Math.abs(difference) >=
							Math.max(noticeable.milliseconds, Math.abs(before.overFloor) * noticeable.time),
				),
			];
		}),
	);
	const sized = ["plain", "node"].flatMap((kind) => {
		const [before, after] = pair(sizeRows, (entry) => entry.kind === kind);
		return [
			row(
				`${builds[kind]}, minified`,
				before?.minified,
				after.minified,
				" B",
				["larger", "smaller"],
				exactly(before?.minified),
			),
			row(
				`${builds[kind]}, gzip`,
				before?.gzip,
				after.gzip,
				" B",
				["larger", "smaller"],
				exactly(before?.gzip),
			),
		];
	});
	const [typesBefore, typesAfter] = pair(typeRows, () => true);
	const typed = [
		row(
			"type instantiations",
			typesBefore?.instantiations,
			typesAfter.instantiations,
			"",
			["more", "fewer"],
			exactly(typesBefore?.instantiations),
		),
		row(
			"types",
			typesBefore?.types,
			typesAfter.types,
			"",
			["more", "fewer"],
			exactly(typesBefore?.types),
		),
	];
	const all = [...timed, ...sized, ...typed];
	// Regressions first, each kind from the largest share of its base.
	const changes = all
		.flatMap((entry) => (entry.change === undefined ? [] : [entry.change]))
		.toSorted((a, b) => Number(b.worse) - Number(a.worse) || b.share - a.share);
	const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
	const regressions = changes.filter((change) => change.worse).length;
	const headers = ["", "base", "PR", "PR − base"];
	// A measurement the base lacks was not compared, so it is not one that did not change.
	const compared = all.filter((entry) => entry.compared).length;
	const alone =
		compared === all.length ? "" : ` ${all.length - compared} more have no base to compare with.`;
	const summary =
		compared === 0
			? `Nothing to compare: the base gave no measurements. The PR's ${all.length} are below.`
			: changes.length === 0
				? `No noticeable change in ${compared} measurements.${alone}`
				: `**${[
						...(regressions === 0 ? [] : [`🔴 ${count(regressions, "regression")}`]),
						...(regressions === changes.length
							? []
							: [`🟢 ${count(changes.length - regressions, "improvement")}`]),
					].join(", ")}** in ${compared} measurements.${alone}\n\n${table(
						headers,
						changes.map((change) => change.cells),
					)}`;
	return `${summary}

<details>
<summary>All ${all.length} measurements, and what counts as a change</summary>

A size or a count is exact, and is shown above when it changes by ${noticeable.exact * 100}% or more. A time is shown when the PR differs from the base in the same direction in every one of the ${rounds} rounds, by at least ${noticeable.milliseconds} ms and ${noticeable.time * 100}% of the base: on a shared runner two runs of the same code differ by more than most changes.

### Startup, over an empty script

Median of ${rounds * runsPerRound} runs, base and PR in the same shuffled rounds.

${table(
	headers,
	timed.map((entry) => entry.cells),
)}

### Size

${table(
	headers,
	sized.map((entry) => entry.cells),
)}

### Type-checking the fixture

${baseTypeFailure === undefined ? "" : `The base does not type-check the benchmark CLI, so only the PR is counted: ${baseTypeFailure}\n\n`}${table(
		headers,
		typed.map((entry) => entry.cells),
	)}

</details>
`;
}

// In `compare` a base that cannot build or run the fixture, as when the PR changes an API the
// fixture uses, is left out and said so; the PR's own failure fails the run.
let baseFailure;
try {
	await build();
	verify();
} catch (error) {
	if (!comparing) {
		throw error;
	}
	baseFailure = String(error.message ?? error).split("\n")[0];
	libraries = libraries.filter((library) => library.tree !== trees[0]);
	crustBuilds = crustBuilds.filter((built) => built.tree !== trees[0]);
	await build();
	verify();
}

if (comparing) {
	console.log(
		(baseFailure === undefined
			? ""
			: `The base could not build or run the benchmark CLI, so only the PR is measured: ${baseFailure}\n\n`) +
			comparison(startup(), size(), types()),
	);
	process.exit(0);
}

let report = `# Results

Generated by \`bun bench.mjs\`; [README.md](./README.md) states the method. Every number is from one machine: compare rows, not machines.

- Crust: \`${crustCommit}\` of this repository
- ${cpus()[0].model.trim()}, ${cpus().length} threads, Linux ${release()}
- Node.js ${version(executables.node)}, Bun ${version(executables.bun)}, TypeScript ${version(tsc).replace("Version ", "")}${wanted("startup") ? `, ${version("hyperfine")}` : ""}
- ${new Date().toISOString().slice(0, 10)}${wanted("startup") ? `, ${rounds * runsPerRound} timed runs per command` : ""}

`;
if (wanted("startup")) {
	report += `## Startup time\n\nWall-clock time of the whole process. "Over floor" subtracts the runtime starting an empty script.\n\n${startupReport(startup())}`;
}
if (wanted("size")) {
	report += `## Bundle size\n\nThe CLI bundled into one minified file for Node.js: what the library adds to a shipped CLI. The \`crust build\` rows are every file the package ships for the command.\n\n${table(
		["", "minified", "minified + gzip"],
		size()
			.toSorted((a, b) => a.minified - b.minified)
			.map((row) => [row.label, kB(row.minified), kB(row.gzip)]),
	)}\n\n`;
}
if (wanted("types")) {
	report += `## Type-checking cost\n\n\`tsc --noEmit\` on the fixture alone. Instantiations and types are exact; times are the median of 10 runs.\n\n${table(
		["", "instantiations", "types", "check time (ms)", "total time (ms)"],
		types()
			.toSorted((a, b) => a.instantiations - b.instantiations)
			.map((row) => [
				row.label,
				String(row.instantiations),
				String(row.types),
				row.check.toFixed(0),
				row.total.toFixed(0),
			]),
	)}\n\n`;
}

if (sections.length === 0) {
	writeFileSync(join(root, "results.md"), report);
	console.log(`Wrote ${join(root, "results.md")}`);
} else {
	console.log(report);
}
