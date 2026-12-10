// Benchmarks one CLI written with Crust and with each alternative. README.md states the method.
// Usage: bun bench.mjs [size] [startup] [types]
// Without a section it runs all three and writes results.md; with sections it prints them.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const root = import.meta.dirname;
const dist = join(root, "dist");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const sections = process.argv.slice(2);
const wanted = (section) => sections.length === 0 || sections.includes(section);

// Each timed command runs `rounds` × `runsPerRound` times. Every round runs all commands in a
// new random order, so load and frequency drift land on every library alike.
const rounds = Number(process.env.BENCH_ROUNDS ?? 5);
const runsPerRound = 20;

// `id` names the fixture `src/<id>.ts`; `packages` is what the fixture imports.
const libraries = [
	{ id: "parseargs", packages: [] },
	{ id: "crust", packages: ["@crustjs/core", "@crustjs/extensions"] },
	{ id: "commander", packages: ["commander"] },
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
	{ args: ["add", "2", "40"], stdout: "42\n" },
	{ args: ["init"], stdout: "init . template=default force=false\n" },
	{
		args: ["init", "app", "--template", "lib", "-f"],
		stdout: "init app template=lib force=true\n",
	},
	{ args: ["--version"], includes: ["1.2.3"] },
	{ args: ["--help"], includes: ["greet", "add", "init"] },
];

const scenarios = [
	{ title: "run a command (`bench greet World -g Hi --times 2 --shout`)", args: cases[0].args },
	{ title: "`bench --help`", args: ["--help"] },
];

const modes = [
	{ title: "Node.js, one bundled file", runtime: "node", dir: "bundled/node", crustBuild: true },
	{
		title: "Node.js, one bundled file, compile cache on (`NODE_COMPILE_CACHE`)",
		runtime: "node",
		dir: "bundled/node",
		crustBuild: true,
		env: { NODE_COMPILE_CACHE: join(dist, "cache", "node-compile-cache") },
	},
	{ title: "Bun, one bundled file", runtime: "bun", dir: "bundled/bun", crustBuild: true },
	{
		title: "Node.js, not bundled (dependencies loaded from `node_modules`)",
		runtime: "node",
		dir: "unbundled",
		crustBuild: false,
	},
];

const crustBuildDir = (id) => join(dist, "crust-build", id);
const crustBuildBin = (id) => join(crustBuildDir(id), ".crust", "root", "bin");

async function build() {
	rmSync(dist, { recursive: true, force: true });
	mkdirSync(join(dist, "cache"), { recursive: true });
	writeFileSync(join(dist, "floor.js"), "");
	// One build per fixture: built together, Bun gives every output the CommonJS helpers and the
	// `createRequire` call that only some of them need.
	for (const library of libraries) {
		const source = {
			entrypoints: [join(root, "src", `${library.id}.ts`)],
			root: join(root, "src"),
			format: "esm",
		};
		for (const target of ["node", "bun"]) {
			await Bun.build({
				...source,
				outdir: join(dist, "bundled", target),
				target,
				minify: true,
				// How Crust's docs tell a CLI bundled without `crust build` to drop its from-source
				// definition checks; no other library reads it.
				define: { __CRUST_BUILT__: "true" },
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
			"bun",
			[join(root, "..", "packages", "crust", "src", "cli.ts"), "build", "--no-typecheck", ...flags],
			{ cwd: project, stdio: ["ignore", "ignore", "inherit"] },
		);
	}
}

function targets(mode) {
	const all = [
		{ label: floorLabel, file: join(dist, "floor.js"), fixture: false },
		...libraries.map((library) => ({
			label: label(library),
			file: join(dist, mode.dir, `${library.id}.js`),
			fixture: true,
		})),
	];
	if (mode.crustBuild) {
		for (const built of crustBuilds.filter((entry) => entry.runtime === mode.runtime)) {
			all.push({
				label: built.label,
				file: join(crustBuildBin(built.id), "bench.js"),
				fixture: true,
			});
		}
	}
	return all;
}

const environment = (mode) => ({
	...process.env,
	// Caches the CLIs write (Crust's code cache, oclif's) stay out of the user's own.
	XDG_CACHE_HOME: join(dist, "cache"),
	...mode.env,
});

function verify() {
	for (const mode of modes) {
		for (const target of targets(mode).filter((entry) => entry.fixture)) {
			for (const expected of cases) {
				const result = spawnSync(executables[mode.runtime], [target.file, ...expected.args], {
					encoding: "utf8",
					env: environment(mode),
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
}

function quantile(values, q) {
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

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
						...order.map(
							(index) =>
								`"${executables[mode.runtime]}" "${all[index].file}" ${scenario.args.join(" ")}`,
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
			const floor = quantile(samples[0].times, 0.5);
			const rows = all
				.map((target, index) => {
					const { times, rss } = samples[index];
					return { label: target.label, median: quantile(times, 0.5), times, rss };
				})
				.toSorted((a, b) => a.median - b.median)
				.map((row) => [
					row.label,
					ms(row.median),
					row.label === floorLabel ? "" : `+${ms(row.median - floor)}`,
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
		const code = readFileSync(join(dist, "bundled", "node", `${library.id}.js`));
		return { label: label(library), minified: code.length, gzip: gzipSync(code).length };
	});
	const built = readdirSync(crustBuildBin("node")).map((file) =>
		readFileSync(join(crustBuildBin("node"), file)),
	);
	rows.push({
		label: crustBuildLabel,
		minified: built.reduce((sum, code) => sum + code.length, 0),
		gzip: built.reduce((sum, code) => sum + gzipSync(code).length, 0),
	});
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
			check: quantile(
				runs.map((output) => read(output, "Check time") * 1000),
				0.5,
			),
			total: quantile(
				runs.map((output) => read(output, "Total time") * 1000),
				0.5,
			),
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
- Node.js ${version(executables.node)}, Bun ${version(executables.bun)}, TypeScript ${version(join(root, "node_modules", ".bin", "tsc")).replace("Version ", "")}, ${version("hyperfine")}
- ${new Date().toISOString().slice(0, 10)}, ${rounds * runsPerRound} timed runs per command

`;
if (wanted("startup")) {
	report += `## Startup time\n\nWall-clock time of the whole process. "Over floor" subtracts the runtime starting an empty script.\n\n${startup()}`;
}
if (wanted("size")) {
	report += `## Bundle size\n\nThe CLI bundled into one minified file for Node.js: what the library adds to a shipped CLI.\n\n${size()}`;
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
