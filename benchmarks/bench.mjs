// Benchmarks one CLI written with Crust and with each alternative. README.md states the method.
// Usage: bun bench.mjs                       # writes results.md; custom runs print to stdout
//        bun bench.mjs compare <base> <head>
//        bun bench.mjs shipped <base> <head>  # only the shipped consumer fixtures
// `compare` measures Crust alone as two built checkouts of this repository have it and prints
// the difference. It installs nothing: not the other libraries, and not this workspace.
import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { cpus, release, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { cliFixture } from "../scripts/cli-fixture.mjs";
import { active, consumers, direct, large, openapi } from "./workloads/index.mjs";

const root = import.meta.dirname;
const shippedOnly = process.argv[2] === "shipped";
const dist = join(root, "dist", shippedOnly ? "consumers" : "");
// What a user installs: the bundles and the packages `crust build` stages, with nothing else.
const shipped = join(dist, "shipped");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const comparing = shippedOnly || process.argv[2] === "compare";
if (process.argv.length !== (comparing ? 5 : 2)) {
	throw new Error("Usage: bun bench.mjs [compare|shipped <base checkout> <head checkout>]");
}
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
		{ id: "crust", packages: ["crustjs"], tree: trees[0] },
		{ id: "commander", packages: ["commander"] },
		{ id: "argparse", packages: ["argparse"] },
		{ id: "yargs", packages: ["yargs"] },
		{ id: "cac", packages: ["cac"] },
		{ id: "citty", packages: ["citty"] },
		{ id: "brocli", packages: ["@drizzle-team/brocli"] },
		{ id: "oclif", packages: ["@oclif/core"] },
		{ id: "clipanion", packages: ["clipanion", "typanion"] },
		{ id: "stricli", packages: ["@stricli/core"] },
		{ id: "optique", packages: ["@optique/core", "@optique/run"] },
		{ id: "cleye", packages: ["cleye"] },
		{ id: "incur", packages: ["incur"] },
		{ id: "gunshi", packages: ["gunshi"] },
	];
}
// In `compare` each checkout's fixture is a copy that resolves framework imports to that checkout.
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
const packageModes = [
	{ kind: "node", runtime: "node", short: "Node.js", title: "`crust build`" },
	{ kind: "bun", runtime: "bun", short: "Bun", title: "`crust build`" },
	{
		kind: "bun-cache",
		runtime: "bun",
		short: "Bun (codeCache: true)",
		title: "`crust build` (`codeCache: true`)",
		codeCache: true,
	},
];
let crustBuilds = trees.flatMap((tree) =>
	[
		...packageModes,
		// Off by default for a Bun package: only the Bun version that built it reads the bytecode.
		{
			kind: "bun-bytecode",
			runtime: "bun",
			flags: ["--bytecode"],
			title: "`crust build --bytecode`",
		},
	].map((build) => ({
		flags: [],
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
		reportSize: true,
		short: "Node.js",
		runtime: "node",
		dir: join(shipped, "node"),
		crustBuilds: ["node"],
	},
	// Left out of `compare`, where every row is Crust's and these would repeat another: a
	// Node.js package has its own cache, and the Bun package is timed below.
	...(comparing
		? []
		: [
				{
					title: "Node.js, one bundled file, compile cache on (`NODE_COMPILE_CACHE`)",
					runtime: "node",
					dir: join(shipped, "node"),
					crustBuilds: ["node"],
					env: { NODE_COMPILE_CACHE: join(shipped, "cache", "node-compile-cache") },
				},
				{
					title: "Bun, one bundled file",
					reportSize: true,
					runtime: "bun",
					dir: join(shipped, "bun"),
					crustBuilds: ["bun"],
				},
			]),
	{
		// Compare opt-in builds only with Crust, not with other libraries.
		title: "Bun, Crust alone: default, compile cache and bytecode",
		short: "Bun",
		runtime: "bun",
		crustBuilds: ["bun", "bun-cache", "bun-bytecode"],
	},
	// Left out of `compare`: Crust ships bundled.
	...(comparing
		? []
		: [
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

let recipeBase = false;

// Use the same fixture in both trees, even across the framework package rename.
function stage(dir, tree, workload) {
	mkdirSync(join(dir, "node_modules", "@crustjs"), { recursive: true });
	if (workload) {
		cpSync(join(root, "workloads", workload.source), join(dir, "crust.ts"));
		workload.prepare?.(dir);
	} else {
		cpSync(join(root, "src", "crust.ts"), join(dir, "crust.ts"));
		cpSync(join(root, "src", "actions.ts"), join(dir, "actions.ts"));
	}
	const file = join(dir, "crust.ts");
	const framework = join(tree.root, "packages/crustjs");
	if (existsSync(join(framework, "package.json"))) {
		symlinkSync(framework, join(dir, "node_modules/crustjs"));
		const required = workload === active ? "apiClient" : workload?.requiredExport;
		if (required) {
			const entry = workload === active ? "crustjs/openapi" : "crustjs";
			const module = Bun.resolveSync(entry, dir);
			const { exports } = new Bun.Transpiler({ loader: "js" }).scan(readFileSync(module));
			if (!exports.includes(required)) throw new Error(`${entry} has no ${required}`);
		}
		const source = cliFixture(readFileSync(file, "utf8"), dir, "crustjs", workload === direct);
		if (workload === direct && source.includes("new Crust(")) recipeBase = true;
		writeFileSync(file, source);
		return;
	}
	if (workload === direct) recipeBase = true;
	const source = readFileSync(file, "utf8")
		.replaceAll('from "crustjs"', 'from "@crustjs/core"')
		.replaceAll('from "crustjs/', 'from "@crustjs/');
	for (const name of readdirSync(join(tree.root, "packages"))) {
		symlinkSync(join(tree.root, "packages", name), join(dir, "node_modules", "@crustjs", name));
	}
	writeFileSync(file, cliFixture(source, dir, "@crustjs/core"));
}

async function bundle(source, folder) {
	for (const target of ["node", "bun"]) {
		await Bun.build({
			...source,
			outdir: join(folder, target),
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
		await bundle(source, shipped);
		if (!comparing) {
			await Bun.build({
				...source,
				outdir: join(dist, "unbundled"),
				target: "node",
				packages: "external",
			});
		}
	}
	for (const built of crustBuilds) {
		buildPackage(built);
	}
}

function buildArtifact(built, workload) {
	const { id, runtime, tree, artifact = "package" } = built;
	const project = crustBuildDir(id);
	if (workload?.starter) {
		// Let the runtime select the starter's package manager. The caller's
		// package manager would change commands in the shipped README.
		const env = environment({ env: { CRUST_TELEMETRY: "0" } });
		delete env.npm_config_user_agent;
		execFileSync(
			executables.bun,
			[
				"src/cli.ts",
				project,
				"--runtime",
				runtime,
				"--artifact",
				"package",
				"--no-install",
				"--no-git",
			],
			{
				cwd: join(tree.root, "packages/create-crust"),
				env,
				timeout: 10_000,
			},
		);
		mkdirSync(join(project, "node_modules"));
		symlinkSync(join(tree.root, "packages/crustjs"), join(project, "node_modules/crustjs"));
	} else {
		if (comparing || workload) {
			stage(join(project, "src"), tree, workload);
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
				crust: { runtime, artifact, codeCache: built.codeCache },
			}),
		);
	}
	compilePackage(built);
	return join(project, ".crust");
}

function buildPackage(built, workload) {
	const stage = buildArtifact(built, workload);
	cpSync(join(stage, "root"), join(shipped, "crust-build", built.id), { recursive: true });
}

function compilePackage({ id, flags, tree }) {
	execFileSync(
		executables.bun,
		[join(tree.root, "packages", "crust", "src", "cli.ts"), "build", "--no-typecheck", ...flags],
		{ cwd: crustBuildDir(id), env: environment(), stdio: ["ignore", "ignore", "inherit"] },
	);
}

function workloadModes(workload, variants = packageModes) {
	return variants.map(({ kind, runtime, short, codeCache }) => {
		const mode = {
			kind,
			runtime,
			short,
			title: `${short} · ${workload.name}`,
			workload,
			scenarios: workload.scenarios,
			packages: [],
			sessionPackages: [],
		};
		for (const tree of trees) {
			const id = [
				tree.key + kind,
				workload === direct ? "direct" : (workload.source ?? "starter/bench"),
			].join("-");
			const built = {
				runtime,
				kind,
				short,
				codeCache,
				tree,
				id,
				flags: [],
				label: workload === direct ? `${tree.name}, direct` : tree.name,
			};
			try {
				buildPackage(built, workload);
				verify([{ ...mode, packages: [built] }], join(shipped, "crust-build", id));
				mode.packages.push(built);
				if (runtime === "node" && workload.session) {
					verify([{ ...mode, scenarios: workload.session, packages: [built] }]);
					mode.sessionPackages.push(built);
				}
			} catch (error) {
				if (!comparing || tree !== trees[0]) {
					throw error;
				}
				// An older checkout may lack an Extension. Keep the other comparisons.
				mode.failure = `${mode.title}${mode.packages.length ? " session" : ""} unavailable on base: ${String(error.message ?? error).split("\n")[0]}`;
			}
		}
		return mode;
	});
}

// Count each installed file once, not the staging copies under .crust/artifacts.
function workloadSizes(built) {
	const dir = join(shipped, "crust-build", built.id);
	const sizes = { js: 0, generated: 0, gzip: 0 };
	for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (!file.isFile()) continue;
		const path = join(file.parentPath, file.name);
		if (path === join(dir, "package.json")) continue;
		const data = readFileSync(path);
		if (file.parentPath === crustBuildBin(built.id)) sizes.js += data.length;
		else sizes.generated += data.length;
		sizes.gzip += gzipSync(data).length;
	}
	return sizes;
}

// Build last so verifying other workloads never copies the embedded runtimes. Reproduce a
// hoisted npm install from the two staged packages, without installing from a registry.
function binaryMode() {
	const title = "Bun host binary";
	const mode = { title, short: title, binaryTargets: [] };
	for (const tree of trees) {
		try {
			const id = `${tree.key}binary`;
			const stage = buildArtifact({
				id,
				tree,
				runtime: "bun",
				artifact: "binary",
				flags: ["--target", "host"],
			});
			const built = JSON.parse(readFileSync(join(stage, "manifest.json"), "utf8"));
			if (built.artifact !== "binary" || built.runtime !== "bun" || built.packages.length !== 1) {
				throw new Error("Expected one Bun host binary package");
			}
			const [platform] = built.packages;
			const install = join(shipped, id, "node_modules");
			for (const pkg of [built.root, platform]) {
				cpSync(join(stage, pkg.dir), join(install, pkg.name), { recursive: true });
			}
			const app = join(install, built.root.name);
			const { bin } = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
			const binaryTargets = [
				{ kind: "Native executable", file: join(install, platform.name, platform.bins.bench) },
				{ kind: "npm launcher (Node.js)", file: join(app, bin.bench), runtime: "node" },
			].map((target) => ({
				...target,
				tree,
				fixture: true,
				label: comparing ? `${tree.name}, ${target.kind}` : target.kind,
			}));
			verify([{ ...mode, binaryTargets }], install);
			mode.binaryTargets.push(...binaryTargets);
		} catch (error) {
			if (!comparing || tree !== trees[0]) throw error;
			mode.failure = `${title} unavailable on base: ${String(error.message ?? error).split("\n")[0]}`;
		}
	}
	return { ...mode, scenarios: [scenarios[0]] };
}

function targets(mode) {
	if (mode.targets) return mode.targets;
	if (mode.binaryTargets) return mode.binaryTargets;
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
	for (const built of mode.packages ??
		crustBuilds.filter((entry) => mode.crustBuilds.includes(entry.kind))) {
		all.push({
			label: built.label,
			workload: mode.workload,
			file: join(crustBuildBin(built.id), "bench.js"),
			fixture: true,
			tree: built.tree,
			kind: built.kind,
		});
	}
	return all;
}

function environment(mode = {}) {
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
		"BENCH_SAMPLES_OUT",
		"BUN_OPTIONS",
		"BUN_INSPECT_PRELOAD",
		"BUN_RUNTIME_TRANSPILER_CACHE_PATH",
		"NODE_COMPILE_CACHE",
		"NODE_DISABLE_COMPILE_CACHE",
		"NODE_ENV",
		"NODE_OPTIONS",
	]) {
		delete env[name];
	}
	return { ...env, ...mode.env };
}

function command(mode, target, file = target.file) {
	const runtime = target.runtime ?? mode.runtime;
	return runtime ? [executables[runtime], file] : [file];
}

function verify(checks = modes, source = shipped) {
	// What ships is checked from a copy outside the workspace, where neither its package.json nor
	// its node_modules can stand in for something a bundle lacks. It is timed in place: Bun reads
	// the listing of every directory above a script, and the system's temporary directory is large.
	const outside = mkdtempSync(join(tmpdir(), "crust-benchmark-"));
	try {
		cpSync(source, join(outside, relative(shipped, source)), { recursive: true });
		for (const mode of checks) {
			for (const target of targets(mode).filter((entry) => entry.fixture)) {
				const copied = target.file.startsWith(shipped);
				const file = copied ? join(outside, relative(shipped, target.file)) : target.file;
				const env = environment(mode);
				if (mode.workload) {
					// Verify the session from a fresh cache, in the same order as its timed launches.
					env.XDG_CACHE_HOME = env.LOCALAPPDATA = mkdtempSync(join(outside, "cold-"));
				}
				const [program, ...args] = command(mode, target, file);
				for (const expected of target.checks ?? mode.scenarios ?? cases) {
					const result = spawnSync(program, [...args, ...expected.args], {
						encoding: "utf8",
						env,
						timeout: comparing ? 10_000 : undefined,
						// Not the workspace either: a file a CLI reads by a relative path is not there.
						cwd: copied ? outside : root,
					});
					const matches =
						result.status === (expected.exitCode ?? 0) &&
						(expected.stderr === undefined || result.stderr === expected.stderr) &&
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

const ms = (value) => value.toFixed(1);

function shuffled(items) {
	const order = [...items];
	for (let last = order.length - 1; last > 0; last--) {
		const pick = Math.floor(Math.random() * (last + 1));
		[order[last], order[pick]] = [order[pick], order[last]];
	}
	return order;
}

const warmup = 3;
const samplesPath = comparing && process.env.BENCH_SAMPLES_OUT;
const diagnostics = samplesPath ? [] : undefined;

function summarize(batches) {
	const times = batches.flat();
	return {
		median: median(times),
		rounds: batches.map(median),
		iqr: quantile(times, 0.75) - quantile(times, 0.25),
		p90: quantile(times, 0.9),
	};
}

function benchmark(mode, scenario, batch, round) {
	const output = join(dist, "hyperfine.json");
	const result = spawnSync(
		"hyperfine",
		[
			"--shell=none",
			`--warmup=${warmup}`,
			`--runs=${runsPerRound}`,
			`--export-json=${output}`,
			// Hyperfine splits a command as a shell would.
			...batch.map((target) =>
				[...command(mode, target), ...(target.args ?? scenario.args)]
					.map((word) => `'${word.replaceAll("'", "'\\''")}'`)
					.join(" "),
			),
		],
		{ env: environment(mode), encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] },
	);
	// A comparison batch has one target. Paired targets share the deferred mode's
	// floor, not its workload name. A full-run warning applies to the entire batch.
	const title = comparing
		? `${mode.short} · ${batch[0].workload?.name ?? mode.workload?.name ?? "benchmark CLI"}`
		: batch.some((target) => target.workload === direct)
			? `${mode.title} and direct`
			: mode.title;
	const label = [title, scenario.args.join(" "), comparing && batch[0].label, `round ${round}`]
		.filter(Boolean)
		.join(" · ");
	if (result.error || result.status !== 0) {
		throw new Error(
			`[${label}] hyperfine failed: ${result.error ?? (result.stderr || result.signal || result.status)}`,
		);
	}
	const warning = result.stderr.trim();
	if (warning) console.error(`[${label}] ${warning}`);
	const { results } = JSON.parse(readFileSync(output, "utf8"));
	return results.map(({ measurements }, i) => {
		const times = measurements.map((m) => m.time_wall_clock.value * 1000);
		const rss = measurements.map((m) => m.memory_peak_resident.value);
		// Never archive Hyperfine's command line, paths, environment or arbitrary stderr.
		diagnostics?.push({
			mode: title,
			args: scenario.args,
			target: batch[i].label,
			round,
			timesMs: times,
			rssBytes: rss,
			warning: Boolean(warning),
		});
		return { times, rss };
	});
}

// One entry for each mode and scenario, with a row for each command timed.
function startup(checks = modes) {
	const tables = [];
	for (const mode of checks) {
		// The direct and deferred variants share a floor and a shuffled round. They still
		// get separate report rows and their own cache files (different bundle paths).
		if (mode.workload === direct) continue;
		const twin =
			mode.workload === large
				? checks.find((other) => other.workload === direct && other.kind === mode.kind)
				: undefined;
		const primary = targets(mode);
		for (const scenario of mode.scenarios ?? scenarios) {
			const paired = twin?.scenarios.includes(scenario);
			const all = paired ? [...primary, ...targets(twin).slice(1)] : primary;
			// Each table starts from empty caches, which its own warm-up runs fill: what a cache
			// holds comes from the command the table times and from no other table or check.
			for (const kept of ["cache", "data", "config"]) {
				rmSync(join(shipped, kept), { recursive: true, force: true });
			}
			const samples = all.map(() => []);
			for (let round = 1; round <= rounds; round++) {
				const order = shuffled(all.keys());
				// Hyperfine warnings identify neither the command nor its position in a batch.
				const batches = comparing ? order.map((i) => [i]) : [order];
				for (const indices of batches) {
					const results = benchmark(
						mode,
						scenario,
						indices.map((i) => all[i]),
						round,
					);
					indices.forEach((index, i) => samples[index].push(results[i]));
				}
			}
			const rows = all.map((target, index) => {
				const rss = samples[index].flatMap((batch) => batch.rss);
				return {
					...target,
					...summarize(samples[index].map((batch) => batch.times)),
					peak: Math.max(...rss),
					medianPeakRss: median(rss),
				};
			});
			if (!mode.binaryTargets) {
				for (const row of rows) row.overFloor = row.median - rows[0].median;
			}
			tables.push({ mode, scenario, rows: rows.slice(0, primary.length) });
			if (paired) {
				tables.push({ mode: twin, scenario, rows: [rows[0], ...rows.slice(primary.length)] });
			}
		}
	}
	return tables;
}

const signed = (value) => `${value < 0 ? "" : "+"}${ms(value)}`;

function startupReport(tables) {
	return tables
		.map(({ mode, scenario, rows }) => {
			// The same file runs both commands. Report its size once, alongside greet.
			const showSize = mode.reportSize && scenario === scenarios[0];
			const headers = [
				"",
				"median (ms)",
				...(mode.binaryTargets ? [] : ["over floor (ms)"]),
				"p90 (ms)",
				"peak memory (MB)",
				...(showSize ? ["bundle (kB)"] : []),
			];
			const values = rows
				.toSorted((a, b) => a.median - b.median)
				.map((row) => [
					row.label,
					ms(row.median),
					...(mode.binaryTargets ? [] : [row.fixture ? signed(row.overFloor) : ""]),
					ms(row.p90),
					(row.peak / 1e6).toFixed(0),
					...(showSize
						? [row.kind === "plain" ? (statSync(row.file).size / 1000).toFixed(1) : ""]
						: []),
				]);
			return `### ${mode.title}: ${scenario.title}\n\n${table(headers, values)}\n\n`;
		})
		.join("");
}

// Keep one typed registration per fixture. Unroll it for separately declared
// commands, or change only the list of names to measure a shared registration loop.
function scaleSource(fixture, names, loop) {
	const source = readFileSync(join(root, "workloads/scaling", fixture + ".ts"), "utf8").replaceAll(
		"\r\n",
		"\n",
	);
	const registration = /^for \(const task of \["task-001"\]\) \{\n([\s\S]*?)\n\}/m;
	if (!registration.test(source)) throw new Error(`Missing command template: ${fixture}`);
	return source.replace(registration, (_, body) =>
		loop
			? `for (const task of ${JSON.stringify(names)}) {\n${body}\n}`
			: names.map((name) => `{ const task = ${JSON.stringify(name)};\n${body}\n}`).join("\n"),
	);
}

const counts = [3, 10, 25, 50, 100, 250, 500, 1000];
const scaleFixtures = [
	["crust-deferred", "Crust (.defer())", "crustjs"],
	["crust", "Crust", "crustjs"],
	["commander", "Commander", "commander"],
	["yargs", "yargs", "yargs"],
	["cac", "CAC", "cac"],
	["citty", "Citty", "citty"],
	["citty-lazy", "Citty (lazy)", "citty"],
	["oclif", "oclif", "@oclif/core"],
	["clipanion", "Clipanion", "clipanion"],
];

async function buildScaling() {
	const dir = join(dist, "scaling");
	const folder = join(shipped, "scaling");
	mkdirSync(dir, { recursive: true });
	const groups = [];
	for (const [layout, title] of [
		["static", "separate declarations"],
		["loop", "registration loop"],
	]) {
		const layouts = ["node", "bun"].map((runtime) => ({
			runtime,
			title: `${runtime === "node" ? "Node.js" : "Bun"} · ${title}`,
			targets: [],
		}));
		for (const count of counts) {
			const names = Array.from(
				{ length: count },
				(_, i) => "task-" + String(i + 1).padStart(3, "0"),
			);
			const last = names.at(-1);
			const middle = names[Math.floor((count - 1) / 2)];
			const checks = [
				{ args: [last, ...cases[0].args.slice(1)], stdout: last + " " + cases[0].stdout },
				{ args: [names[0], "Amy"], stdout: names[0] + " Hello, Amy!\n" },
				{ args: [middle, "Cat", "-s"], stdout: middle + " HELLO, CAT!\n" },
				{ args: ["--help"], includes: names },
				{ args: [last, "--help"], includes: ["greeting", "times", "shout"] },
			];
			for (const [fixture, label] of scaleFixtures) {
				const name = `${layout}-${fixture}-${count}`;
				const file = join(dir, name + ".ts");
				writeFileSync(file, scaleSource(fixture, names, layout === "loop"));
				await bundle(
					{ entrypoints: [file], root: dir, format: "esm", naming: name + ".mjs" },
					folder,
				);
				for (const mode of layouts) {
					mode.targets.push({
						label,
						file: join(folder, mode.runtime, name + ".mjs"),
						fixture: true,
						checks,
						args: checks[0].args,
						times: [],
						peak: 0,
					});
				}
			}
		}
		groups.push(...layouts);
	}
	verify(groups, folder);
	return groups;
}

function scalingReport(groups) {
	// Interleave sizes within a round so a change in host load doesn't favor one size.
	for (let round = 1; round <= rounds; round++) {
		for (const mode of shuffled(groups)) {
			const batch = shuffled(mode.targets);
			const results = benchmark(mode, { args: [] }, batch, round);
			batch.forEach((target, index) => {
				target.times.push(...results[index].times);
				target.peak = Math.max(target.peak, ...results[index].rss);
			});
		}
	}
	const headers = ["Framework", "Version", ...counts.map((n) => n + " commands")];
	const tables = groups.map(({ title, targets }) => {
		const metric = (value) =>
			table(
				headers,
				scaleFixtures.map(([, label, pkg]) => [
					label,
					pkg === "crustjs" ? crustCommit : manifest.dependencies[pkg],
					...targets.filter((target) => target.label === label).map(value),
				]),
			);
		return `### ${title}

${metric(({ times }) => ms(median(times)))}

<details>
<summary>p90, peak memory and bundle size</summary>

**p90 (ms)**

${metric(({ times }) => ms(quantile(times, 0.9)))}

**Peak memory (MB)**

${metric(({ peak }) => (peak / 1e6).toFixed(0))}

**Bundle (kB)**

${metric(({ file }) => (statSync(file).size / 1000).toFixed(1))}

</details>`;
	});
	return `## Command scaling

Median launch-to-exit time in milliseconds for the last command in each plain bundle. Each command takes the same argument and three flags. Lower is faster. See [how the commands are declared](./README.md#command-scaling).

${tables.join("\n\n")}\n\n`;
}

// Only the PR report measures package size and type instantiations.
function nodePackageSizes() {
	return crustBuilds
		.filter((built) => built.kind === "node")
		.map((built) => {
			const files = readdirSync(crustBuildBin(built.id)).map((file) =>
				readFileSync(join(crustBuildBin(built.id), file)),
			);
			return {
				tree: built.tree,
				minified: files.reduce((sum, code) => sum + code.length, 0),
				gzip: files.reduce((sum, code) => sum + gzipSync(code).length, 0),
			};
		});
}

// What tsc said when the base, which built and ran the fixture, did not type-check it.
let baseTypeFailure;

function typeInstantiations() {
	// Compare both checkouts with the head compiler.
	const tsc = join(trees[1].root, "node_modules", ".bin", "tsc");
	return libraries.flatMap((library) => {
		const project = join(dist, "types", library.id);
		mkdirSync(project, { recursive: true });
		writeFileSync(
			join(project, "tsconfig.json"),
			JSON.stringify({ extends: join(root, "tsconfig.json"), include: [entry(library)] }),
		);
		let output;
		try {
			output = execFileSync(tsc, ["-p", project, "--extendedDiagnostics"], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "inherit"],
			});
		} catch (error) {
			// As with a base that cannot run the fixture: it is left out, and the PR is still counted.
			if (library.tree !== trees[0]) {
				throw error;
			}
			baseTypeFailure = String(error.stdout ?? error.message)
				.trim()
				.split("\n")[0];
			return [];
		}
		const instantiations = Number(output.match(/^Instantiations:\s+(\d+)/m)[1]);
		return [{ tree: library.tree, instantiations }];
	});
}

const version = (command, args = ["--version"]) =>
	execFileSync(command, args, { encoding: "utf8" }).trim();

// Unlike startup overhead, these measurements include the entire child process. Setup,
// cache seeding and cleanup stay outside the timed intervals.
function elapsed(run) {
	const start = performance.now();
	run();
	return performance.now() - start;
}

function cacheCycle({ id, runtime, short }, workload) {
	const home = mkdtempSync(join(dist, "cold-"));
	const env = environment({ env: { XDG_CACHE_HOME: home, LOCALAPPDATA: home } });
	const file = join(crustBuildBin(id), "bench.js");
	const launch = (args) =>
		elapsed(() =>
			execFileSync(executables[runtime], [file, ...args], {
				env,
				stdio: ["ignore", "ignore", "inherit"],
				timeout: 10_000,
			}),
		);
	try {
		if (runtime === "bun") {
			// The warm startup table never sees the launch that writes the compile cache.
			const { args } = workload?.scenarios[0] ?? scenarios[0];
			const label = `${short} · ${workload ? workload.name + " · " : ""}${args[0]}`;
			return {
				[`${label} · first launch`]: launch(args),
				[`${label} · second launch`]: launch(args),
				[`${label} · third launch`]: launch(args),
			};
		}
		if (workload) {
			const steps = workload.session.map(({ args }) => ({ args, ms: launch(args) }));
			const total = steps.reduce((sum, step) => sum + step.ms, 0);
			return { steps, [`${workload.name} · mixed session (${steps.length} launches)`]: total };
		}
		const [{ args: greet }, { args: help }] = scenarios;
		const first = launch(greet);
		const second = launch(greet);
		const third = launch(greet);
		// Measure whether switching commands pays for a new cache or directory sweep.
		const dir = join(home, "crust-code-cache", ...(process.platform === "win32" ? ["Cache"] : []));
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		for (let i = 0; i < 500; i++) {
			writeFileSync(join(dir, `other-${i}`), "");
		}
		const add = cases.find(({ args }) => args[0] === "add").args;
		launch(add);
		const switched = launch(add);

		// Compare the same third launch against a cache written by a different command.
		env.XDG_CACHE_HOME = env.LOCALAPPDATA = join(home, "after-help");
		launch(help);
		launch(help);
		return {
			"greet · first launch": first,
			"greet · second launch": second,
			"greet · third launch": third,
			"greet · third launch after two --help runs": launch(greet),
			"add · second launch with 500 other entries": switched,
		};
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function buildCycle(built) {
	const result = {};
	const steps = [];
	for (const flags of shuffled([[], ["--no-validate"]])) {
		rmSync(join(crustBuildDir(built.id), ".crust"), { recursive: true, force: true });
		const ms = elapsed(() => compilePackage({ ...built, flags }));
		steps.push({ args: flags, ms });
		result[flags.length ? "unchecked" : "validated"] = ms;
	}
	const label = `${built.short} · ${large.name}`;
	return {
		steps,
		[`${label} · validated`]: result.validated,
		[`${label} · without validation`]: result.unchecked,
	};
}

function timing(before, after) {
	// The empty runtime subtracts the same floor from both medians, not from the spread.
	const delta = before ? after.median - before.median : 0;
	return {
		baseIqr: before?.iqr,
		prIqr: after.iqr,
		rounds: after.rounds.length,
		agreed: before?.rounds.filter((value, i) => (after.rounds[i] - value) * delta > 0).length,
	};
}

function durationRows(packages, repetitions, measure) {
	const samples = new Map(packages.map((built) => [built.tree, new Map()]));
	for (let round = 0; round < rounds; round++) {
		for (let run = 0; run < repetitions; run++) {
			for (const built of shuffled(packages)) {
				const times = samples.get(built.tree);
				const { steps, ...durationsMs } = measure(built);
				diagnostics?.push({
					round: round + 1,
					run: run + 1,
					target: built.tree.name,
					durationsMs,
					steps,
				});
				for (const [name, value] of Object.entries(durationsMs)) {
					if (!times.has(name)) {
						times.set(
							name,
							Array.from({ length: rounds }, () => []),
						);
					}
					times.get(name)[round].push(value);
				}
			}
		}
	}
	const current = samples.get(trees.at(-1));
	const base = comparing ? samples.get(trees[0]) : undefined;
	return [...current].map(([name, after]) => {
		const previous = base?.get(name);
		const baseline = previous && summarize(previous);
		const result = summarize(after);
		return {
			name,
			unit: "duration",
			base: baseline?.median,
			pr: result.median,
			timing: timing(baseline, result),
		};
	});
}

function nodeCacheRows(workloads) {
	return [
		...durationRows(
			crustBuilds.filter((built) => built.kind === "node"),
			runsPerRound,
			cacheCycle,
		),
		...workloads.flatMap(({ runtime, sessionPackages, workload }) =>
			runtime === "node" && workload.session
				? durationRows(sessionPackages, runsPerRound, (built) => cacheCycle(built, workload))
				: [],
		),
	];
}

function bunCacheRows(workloads) {
	return packageModes
		.filter(({ runtime }) => runtime === "bun")
		.flatMap(({ kind }) => [
			...durationRows(
				crustBuilds.filter((built) => built.kind === kind),
				runsPerRound,
				cacheCycle,
			),
			...workloads.flatMap((mode) =>
				mode.kind === kind && (mode.workload === large || mode.workload === openapi)
					? durationRows(mode.packages, runsPerRound, (built) => cacheCycle(built, mode.workload))
					: [],
			),
		]);
}

// These tables measure Crust alone. Do not rank them against the three-command fixtures.
function workloadReport(workloads) {
	const rows = startup(workloads).map(({ mode, scenario, rows }) => {
		const [, app] = rows;
		return [
			mode.workload.name,
			mode.short,
			`\`${scenario.label ?? scenario.args[0]}\``,
			ms(app.median),
			signed(app.overFloor),
			ms(app.p90),
		];
	});
	const cache = (measurements) =>
		measurements.map(({ name, pr, timing }) => [name, ms(pr), ms(timing.prIqr)]);
	return `## Crust workloads

Built runtime packages, timed after warm-up. The API call uses a local fixture and a simulated response, not the network.

${table(["Workload", "Runtime", "Command", "median (ms)", "over floor (ms)", "p90 (ms)"], rows)}

### Node.js cache

Whole-process wall times, each sequence starting with a fresh cache. IQR is the width of the middle half of the samples.

${table(["Launch or session", "median (ms)", "IQR (ms)"], cache(nodeCacheRows(workloads)))}

### Bun cache

Three launches per fresh cache, without warm-up. Only the opt-in package writes the compile cache on launch 2.

${table(["Launch", "median (ms)", "IQR (ms)"], cache(bunCacheRows(workloads)))}

`;
}

function sizeRowsFor(mode, group) {
	const [base, head] = trees.map((tree) => {
		const built = mode.packages.find((entry) => entry.tree === tree);
		return built && workloadSizes(built);
	});
	return [
		["js", "JavaScript"],
		["generated", "generated files"],
		["gzip", "combined gzip"],
	].map(([key, label]) => ({
		name: `${mode.title} · ${label}`,
		group,
		unit: "bytes",
		base: base?.[key],
		pr: head[key],
	}));
}

// No extra timing matrix: verify each installed CLI before measuring its files.
function shippedSizes() {
	const defaults = packageModes.filter(({ codeCache }) => !codeCache);
	const modes = consumers.flatMap((workload) => workloadModes(workload, defaults));
	return {
		title: "Bundle size",
		rows: modes.flatMap((mode) => sizeRowsFor(mode, "Shipped CLIs · crust build")),
		notes: modes.flatMap((mode) => mode.failure ?? []),
	};
}

// What `compare` prints: the areas `scripts/perf-report.ts` renders, a row for each thing measured
// in the PR with the base's value when it has one. That script decides what counts as a change.
function comparison(startupTables, sizeRows, typeRows, workloads) {
	const [base, pr] = trees;
	const pair = (rows, same) => [
		rows.find((row) => row.tree === base && same(row)),
		rows.find((row) => row.tree === pr && same(row)),
	];
	const row = (name, unit, before, after, more) => ({
		name,
		unit,
		...(before !== undefined && { base: before }),
		pr: after,
		...more,
	});
	const builds = {
		plain: "plain bundle",
		...Object.fromEntries(packageModes.map(({ kind, title }) => [kind, title])),
	};
	builds["bun-bytecode"] = "`crust build --bytecode`";
	const timed = [];
	const memory = [];
	for (const { mode, scenario, rows } of startupTables) {
		for (const kind of Object.keys(builds)) {
			const [before, after] = pair(rows, (entry) => entry.kind === kind);
			if (after === undefined) continue;
			const name = `${mode.short} · \`${scenario.label ?? scenario.args[0]}\` · ${mode.workload?.name ?? builds[kind]}`;
			timed.push(
				row(name, "ms", before?.overFloor, after.overFloor, { timing: timing(before, after) }),
			);
			if (mode.runtime === "bun" && direct.scenarios.includes(scenario)) {
				memory.push(row(name, "rss", before?.medianPeakRss, after.medianPeakRss));
			}
		}
	}
	const binary = startupTables.find(({ mode }) => mode.binaryTargets);
	const [sizeBefore, sizeAfter] = pair(sizeRows, () => true);
	const [typesBefore, typesAfter] = pair(typeRows, () => true);
	const group = "Benchmark CLI · Node.js bin files";
	const distribution = workloads.flatMap((mode) =>
		sizeRowsFor(mode, "Runtime packages · crust build"),
	);
	const recipeNotes = recipeBase
		? [
				"Base uses lazy recipes for both 100-command variants. The direct row measures migration to direct declarations.",
			]
		: [];
	return [
		{
			title: "Startup time",
			notes: [
				`Median overhead vs. an empty script · ${rounds * runsPerRound} runs per command.`,
				...recipeNotes,
				...(baseFailure === undefined ? [] : [`Base build or startup failed: ${baseFailure}`]),
				...workloads.flatMap((mode) => (mode.failure ? [mode.failure] : [])),
			],
			rows: timed,
		},
		{
			title: "Peak RSS",
			notes: [
				`Median of the per-process peaks from ${rounds * runsPerRound} timed launches per command, including the runtime. Informational only; see the perf-samples artifact for the spread.`,
				...recipeNotes,
			],
			rows: memory,
		},
		{
			title: `${binary.mode.title} startup`,
			notes: [
				`Median wall time · ${rounds * runsPerRound} runs per command.`,
				...(binary.mode.failure ? [binary.mode.failure] : []),
			],
			rows: binary.rows
				.filter((entry) => entry.tree === pr)
				.map((after) => {
					const before = binary.rows.find(
						(entry) => entry.tree === base && entry.kind === after.kind,
					);
					return row(
						`${after.kind} · \`${binary.scenario.args[0]}\``,
						"duration",
						before?.median,
						after.median,
						{
							timing: timing(before, after),
						},
					);
				}),
		},
		{
			title: "Node.js cache",
			notes: [
				`Median wall time · ${rounds * runsPerRound} fresh caches per workload and checkout. Each mixed session sums sequential launches sharing one cache.`,
			],
			rows: nodeCacheRows(workloads),
		},
		{
			title: "Bun cache",
			notes: [
				`Median wall time · ${rounds * runsPerRound} fresh caches per workload and checkout. Three launches without warm-up. Only codeCache: true requests caching (ignored on older bases). Eligible packages write on launch 2 and reuse on launch 3.`,
			],
			rows: bunCacheRows(workloads),
		},
		{
			title: "Build time",
			notes: [`Median wall time · ${rounds} clean builds per case · TypeScript excluded.`],
			rows: workloads.flatMap((mode) =>
				mode.workload === large ? durationRows(mode.packages, 1, buildCycle) : [],
			),
		},
		{
			title: "Bundle size",
			rows: [
				row("`crust build` · minified", "bytes", sizeBefore?.minified, sizeAfter.minified, {
					group,
				}),
				row("`crust build` · gzip", "bytes", sizeBefore?.gzip, sizeAfter.gzip, {
					group,
				}),
				...distribution,
			],
		},
		{
			title: "Type checking",
			notes:
				baseTypeFailure === undefined
					? []
					: [`Benchmark CLI failed to type-check on base: ${baseTypeFailure}`],
			rows: [
				row(
					"Instantiations · benchmark CLI",
					"count",
					typesBefore?.instantiations,
					typesAfter.instantiations,
				),
			],
		},
	];
}

// Allow a focused build and execution check without the timed suites.
if (shippedOnly) {
	rmSync(dist, { recursive: true, force: true });
	console.log(JSON.stringify(shippedSizes(), null, 2));
	process.exit(0);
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

const workloads = [large, direct, openapi, active].flatMap((workload) => workloadModes(workload));

if (comparing) {
	// Check the shipped fixtures before spending time on the timed suites.
	const consumerSizes = shippedSizes();
	const areas = comparison(
		startup([...modes, ...workloads, binaryMode()]),
		nodePackageSizes(),
		typeInstantiations(),
		workloads,
	);
	areas.push(consumerSizes);
	if (samplesPath) {
		writeFileSync(
			samplesPath,
			JSON.stringify({
				rounds,
				runsPerRound,
				warmup,
				platform: process.platform,
				arch: process.arch,
				node: version(executables.node),
				bun: version(executables.bun),
				samples: diagnostics,
			}),
		);
	}
	console.log(JSON.stringify(areas, null, 2));
	process.exit(0);
}

const scaling = await buildScaling();
const binary = binaryMode();
const report = `# Results

Generated by \`bun bench.mjs\`; [README.md](./README.md) states the method. Every number is from one machine: compare rows, not machines.

- Crust: \`${crustCommit}\` of this repository
- ${cpus()[0].model.trim()}, ${cpus().length} threads, Linux ${release()}
- Node.js ${version(executables.node)}, Bun ${version(executables.bun)}, ${version("hyperfine")}
- ${new Date().toISOString().slice(0, 10)}, ${rounds * runsPerRound} timed runs per command

${scalingReport(scaling)}## Startup time

Compare the plain bundles within each table. Times cover launch to exit after warm-up. "Over floor" subtracts an empty script. Peak memory includes the runtime; bundle size counts only the minified JavaScript. The Node.js \`crust build\` row uses its own warm cache, distinct from Node’s module cache.

${startupReport(startup([...modes, binary]))}${workloadReport(workloads)}`.trimEnd();

if (process.env.BENCH_ROUNDS !== undefined || process.env.BENCH_RUNS !== undefined) {
	console.log(report);
} else {
	writeFileSync(join(root, "results.md"), report + "\n");
	console.log(`Wrote ${join(root, "results.md")}`);
}
