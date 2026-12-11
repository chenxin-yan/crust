// Benchmarks one CLI written with Crust and with each alternative. README.md states the method.
// Usage: bun bench.mjs [size] [startup] [types]
// Without a section it runs all three and writes results.md; with sections it prints them.
import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { cpus, release, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const root = import.meta.dirname;
const dist = join(root, "dist");
// What a user installs: the bundles and the packages `crust build` stages, with nothing else.
const shipped = join(dist, "shipped");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const sections = process.argv.slice(2);
const wanted = (section) => sections.length === 0 || sections.includes(section);

// Each timed command runs `rounds` × `runsPerRound` times. Every round runs all commands in a
// new random order, so load and frequency drift land on every library alike.
const rounds = Number(process.env.BENCH_ROUNDS ?? 5);
if (!Number.isInteger(rounds) || rounds < 1) {
	throw new Error("BENCH_ROUNDS must be a whole number of at least 1.");
}
const runsPerRound = 20;

// `id` names the fixture `src/<id>.ts`; `packages` is what the fixture imports.
const libraries = [
	{ id: "parseargs", packages: [] },
	{ id: "crust", packages: ["@crustjs/core", "@crustjs/extensions"] },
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

// The last commit that changed Crust's packages: the source the numbers are for.
const crustCommit =
	execFileSync("git", ["log", "-1", "--format=%h", "--", "../packages"], {
		cwd: root,
		encoding: "utf8",
	}).trim() +
	(execFileSync("git", ["status", "--porcelain", "--", "../packages"], {
		cwd: root,
		encoding: "utf8",
	}) === ""
		? ""
		: ", modified");

function label(library) {
	if (library.id === "parseargs") {
		return "no framework (`node:util` parseArgs)";
	}
	if (library.id === "crust") {
		return `**crust** (${crustCommit})`;
	}
	return `${library.id} ${manifest.dependencies[library.packages[0]]}`;
}
const crustBuildLabel = "**crust**, built with `crust build`";
// `crust build` runtime packages, by the directory each is built in.
const crustBuilds = [
	{ id: "node", runtime: "node", flags: [], label: crustBuildLabel },
	{ id: "bun", runtime: "bun", flags: [], label: crustBuildLabel },
	// Off by default for a Bun package: only the Bun version that built it reads the bytecode.
	{
		id: "bun-bytecode",
		runtime: "bun",
		flags: ["--bytecode"],
		label: "**crust**, built with `crust build --bytecode`",
	},
];
const crustBuild = (id) => crustBuilds.find((built) => built.id === id);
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
		runtime: "node",
		dir: join(shipped, "node"),
		crustBuilds: ["node"],
	},
	{
		title: "Node.js, one bundled file, compile cache on (`NODE_COMPILE_CACHE`)",
		runtime: "node",
		dir: join(shipped, "node"),
		crustBuilds: ["node"],
		env: { NODE_COMPILE_CACHE: join(shipped, "cache", "node-compile-cache") },
	},
	{
		title: "Bun, one bundled file",
		runtime: "bun",
		dir: join(shipped, "bun"),
		crustBuilds: ["bun"],
	},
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
];

const crustBuildDir = (id) => join(dist, "crust-build", id);
const crustBuildBin = (id) => join(shipped, "crust-build", id, "bin");

async function build() {
	rmSync(dist, { recursive: true, force: true });
	mkdirSync(join(shipped, "cache"), { recursive: true });
	writeFileSync(join(shipped, "floor.mjs"), "");
	// One build per fixture: built together, Bun gives every output the CommonJS helpers and the
	// `createRequire` call that only some of them need.
	for (const library of libraries) {
		const source = {
			entrypoints: [join(root, "src", `${library.id}.ts`)],
			root: join(root, "src"),
			format: "esm",
			naming: "[name].mjs",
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
		await Bun.build({
			...source,
			outdir: join(dist, "unbundled"),
			target: "node",
			packages: "external",
		});
	}
	for (const { id, runtime, flags } of crustBuilds) {
		const project = crustBuildDir(id);
		mkdirSync(join(project, "src"), { recursive: true });
		cpSync(join(root, "src", "crust.ts"), join(project, "src", "crust.ts"));
		cpSync(join(root, "src", "actions.ts"), join(project, "src", "actions.ts"));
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
			[join(root, "..", "packages", "crust", "src", "cli.ts"), "build", "--no-typecheck", ...flags],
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
		})),
	];
	for (const id of mode.crustBuilds) {
		all.push({
			label: crustBuild(id).label,
			file: join(crustBuildBin(id), "bench.js"),
			fixture: true,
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

function startup() {
	let report = "";
	for (const mode of modes) {
		const all = targets(mode);
		for (const scenario of scenarios) {
			// Each table starts from empty caches, which its own warm-up runs fill: what a cache
			// holds comes from the command the table times and from no other table or check.
			for (const kept of ["cache", "data", "config"]) {
				rmSync(join(shipped, kept), { recursive: true, force: true });
			}
			const samples = all.map(() => ({ times: [], rss: [] }));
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
					for (const measurement of results[position].measurements) {
						samples[index].times.push(measurement.time_wall_clock.value * 1000);
						samples[index].rss.push(measurement.memory_peak_resident.value);
					}
				}
			}
			const floor = median(samples[0].times);
			const rows = all
				.map((target, index) => {
					const { times, rss } = samples[index];
					return { label: target.label, median: median(times), times, rss };
				})
				.toSorted((a, b) => a.median - b.median)
				.map((row) => [
					row.label,
					ms(row.median),
					row.label === floorLabel
						? ""
						: `${row.median < floor ? "" : "+"}${ms(row.median - floor)}`,
					ms(quantile(row.times, 0.9)),
					(Math.max(...row.rss) / 1e6).toFixed(0),
				]);
			report += `### ${mode.title}: ${scenario.title}\n\n${table(
				["", "median (ms)", "over floor (ms)", "p90 (ms)", "peak memory (MB)"],
				rows,
			)}\n\n`;
		}
	}
	return report;
}

function size() {
	const rows = libraries.map((library) => {
		const code = readFileSync(join(shipped, "node", `${library.id}.mjs`));
		return { label: label(library), minified: code.length, gzip: gzipSync(code).length };
	});
	// Every file the package ships for the command: a launcher and a bundle, and with bytecode
	// the bundle in both forms and its bytecode.
	for (const [id, name] of [
		["node", crustBuildLabel],
		["bun-bytecode", `${crustBuild("bun-bytecode").label} (Bun)`],
	]) {
		const files = readdirSync(crustBuildBin(id)).map((file) =>
			readFileSync(join(crustBuildBin(id), file)),
		);
		rows.push({
			label: name,
			minified: files.reduce((sum, code) => sum + code.length, 0),
			gzip: files.reduce((sum, code) => sum + gzipSync(code).length, 0),
		});
	}
	return `${table(
		["", "minified", "minified + gzip"],
		rows
			.toSorted((a, b) => a.minified - b.minified)
			.map((row) => [row.label, kB(row.minified), kB(row.gzip)]),
	)}\n\n`;
}

function types() {
	const tsc = join(root, "node_modules", ".bin", "tsc");
	const rows = libraries.map((library) => {
		const project = join(dist, "types", library.id);
		mkdirSync(project, { recursive: true });
		writeFileSync(
			join(project, "tsconfig.json"),
			JSON.stringify({
				extends: join(root, "tsconfig.json"),
				include: [join(root, "src", `${library.id}.ts`)],
			}),
		);
		// A fixture with a type error fails here: tsc exits non-zero.
		const runs = Array.from({ length: 10 }, () =>
			execFileSync(tsc, ["-p", project, "--extendedDiagnostics"], { encoding: "utf8" }),
		);
		const read = (output, name) =>
			Number(output.match(new RegExp(`^${name}:\\s+([\\d.]+)`, "m"))[1]);
		return {
			label: label(library),
			instantiations: read(runs[0], "Instantiations"),
			types: read(runs[0], "Types"),
			check: median(runs.map((output) => read(output, "Check time") * 1000)),
			total: median(runs.map((output) => read(output, "Total time") * 1000)),
		};
	});
	return `${table(
		["", "instantiations", "types", "check time (ms)", "total time (ms)"],
		rows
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

const version = (command, args = ["--version"]) =>
	execFileSync(command, args, { encoding: "utf8" }).trim();

await build();
verify();

let report = `# Results

Generated by \`bun bench.mjs\`; [README.md](./README.md) states the method. Every number is from one machine: compare rows, not machines.

- Crust: \`${crustCommit}\` of this repository
- ${cpus()[0].model.trim()}, ${cpus().length} threads, Linux ${release()}
- Node.js ${version(executables.node)}, Bun ${version(executables.bun)}, TypeScript ${version(join(root, "node_modules", ".bin", "tsc")).replace("Version ", "")}${wanted("startup") ? `, ${version("hyperfine")}` : ""}
- ${new Date().toISOString().slice(0, 10)}${wanted("startup") ? `, ${rounds * runsPerRound} timed runs per command` : ""}

`;
if (wanted("startup")) {
	report += `## Startup time\n\nWall-clock time of the whole process. "Over floor" subtracts the runtime starting an empty script.\n\n${startup()}`;
}
if (wanted("size")) {
	report += `## Bundle size\n\nThe CLI bundled into one minified file for Node.js: what the library adds to a shipped CLI. The \`crust build\` rows are every file the package ships for the command.\n\n${size()}`;
}
if (wanted("types")) {
	report += `## Type-checking cost\n\n\`tsc --noEmit\` on the fixture alone. Instantiations and types are exact; times are the median of 10 runs.\n\n${types()}`;
}

if (sections.length === 0) {
	writeFileSync(join(root, "results.md"), report);
	console.log(`Wrote ${join(root, "results.md")}`);
} else {
	console.log(report);
}
