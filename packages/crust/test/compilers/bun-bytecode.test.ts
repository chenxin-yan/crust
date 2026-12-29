import { spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { JsonObject } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import { testEnv } from "../../../../vite.shared.ts";
import { build } from "../../src/build.ts";
import { defined, floorRuntime, linkFramework, requireTool } from "../support/helpers.ts";

const bun = which("bun");

/**
 * The Bun on PATH, which builds, and each other Bun from core's floor (1.4.0) installed in mise's
 * directory, run by path.
 */
const runtimeBuns = (): Array<string> => {
	const installs = join(homedir(), ".local", "share", "mise", "installs", "bun");
	const installed = existsSync(installs)
		? readdirSync(installs).map((name) => join(installs, name, "bin", "bun"))
		: [];
	const found = new Map<string, string>();
	for (const path of [requireTool("bun"), ...installed]) {
		if (!existsSync(path) || found.has(realpathSync(path))) {
			continue;
		}
		const version = spawnSync(path, ["--version"], { encoding: "utf8", timeout: 10_000 });
		const [major = 0, minor = 0] = version.stdout.trim().split(".").map(Number);
		if (major > 1 || (major === 1 && minor >= 4)) {
			found.set(realpathSync(path), path);
		}
	}
	return [...found.values()];
};

/**
 * An app with a top-level await, a lazily loaded command module, and a `where` command naming the
 * bundle form it runs in (from its stack), which no other command prints.
 */
const APP = `import { defineCommand, execute } from "crustjs";
import { help, version } from "crustjs/extensions";
import { greet } from "./greet.ts";
import virtual from "./answer.ts";
import { helperMain } from "./helper.ts";
await Promise.resolve();
const strict = (function () { return this === undefined; })();
const where = defineCommand("where", { description: "Where" }).action(({ stdout }) => stdout(/_pre\\.\\w+\\.js/.exec(new Error().stack ?? "")?.[0] ?? "pre.js"));
const facts = defineCommand("facts", { description: "Facts" }).action(({ stdout }) => stdout(JSON.stringify({ strict, virtual, helperMain, url: import.meta.url.endsWith("/bin/pre.js"), dir: import.meta.dir.endsWith("/bin"), marker: typeof __CRUST_BUILT__ !== "undefined" })));
const fail = defineCommand("fail", { description: "Fail" }).action(() => { throw new Error("failed on purpose"); });
await execute(defineCommand("pre", { description: "Bytecode test" }).extend(help(), version("1.2.3")).add(greet).add(where).add(facts).add(fail));
`;
const GREET = `import { defineCommand } from "crustjs";
export const greet = defineCommand("greet", { description: "Greet" }).flags({ name: { type: "string", default: "anon", description: "Name" } }).action(({ flags, stdout }) => stdout(flags.name));
`;
/** Only the entry is main: in the plain bundle Bun folds this module's check to false. */
const HELPER = `export const helperMain = import.meta.main;
if (import.meta.main) console.log("helper ran as main");
`;
const PLUGIN = `export default { name: "answer", setup(build) {
	build.onLoad({ filter: /answer\\.ts$/ }, () => ({ contents: "export default 42;", loader: "ts" }));
} };
`;
/** Lines compared between the plain bundle and the bytecode build; `where` differs by design. */
const ARGVS = [
	[],
	["--help"],
	["--version"],
	["greet"],
	["greet", "--help"],
	["greet", "-n", "x"],
	["facts"],
	["fail"],
	["nope"],
	["greet", "--nope"],
];

const installPackage = (nodeModules: string, name: string, index: string) => {
	mkdirSync(join(nodeModules, name), { recursive: true });
	writeFileSync(
		join(nodeModules, name, "package.json"),
		JSON.stringify({ name, version: "1.0.0", type: "module", main: "index.js" }),
	);
	writeFileSync(join(nodeModules, name, "index.js"), index);
};

/** Runs the `pre.js` launcher in `dir`. */
const run = (
	dir: string,
	args: ReadonlyArray<string>,
	command = requireTool("bun"),
	env: NodeJS.ProcessEnv = testEnv,
) => {
	const { stdout, stderr, status } = spawnSync(command, [join(dir, "pre.js"), ...args], {
		encoding: "utf8",
		env: { PATH: process.env.PATH, ...env },
		stdio: ["ignore", "pipe", "pipe"],
		timeout: 10_000,
	});
	return { stdout, stderr, status };
};

const runAll = (dir: string) => ARGVS.map((argv) => run(dir, argv));

describe.skipIf(bun === null || process.platform === "win32")("launchers of a Bun package", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-bytecode-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const shipped = ["_pre.bytecode.js", "_pre.bytecode.js.jsc"];
	/** The plain bundle, which either launcher must behave as. */
	const plainBuild = { codeCache: false };
	const cachedBuild = { codeCache: true };
	const plainLine = ["code cache off: set crust.codeCache to true to enable it"];

	/** The bundle's first launches with a cache directory of its own: without, writing and reading the cache. */
	const launches = (args: ReadonlyArray<string>, runtime: string) => {
		const home = mkdtempSync(join(tmpdir(), "crust-bun-cache-"));
		try {
			return [1, 2, 3].map(() => run(bin, args, runtime, { XDG_CACHE_HOME: home }));
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	};

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	/** Builds the files in `src/` and returns what the Bundle line says about the launcher. */
	const buildProject = async (
		files: Record<string, string>,
		options: {
			bytecode?: boolean;
			validate?: boolean;
			minify?: boolean;
			crust?: JsonObject | undefined;
			dependencies?: Record<string, string> | undefined;
			/** Installed ES module packages: each name's `index.js`. */
			packages?: Record<string, string> | undefined;
		} = {},
	) => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		linkFramework(tmpDir);
		for (const [name, index] of Object.entries(options.packages ?? {})) {
			installPackage(join(tmpDir, "node_modules"), name, index);
		}
		writeFileSync(
			join(tmpDir, "package.json"),
			JSON.stringify({
				name: "pre",
				version: "0.1.0",
				dependencies: options.dependencies,
				crust: {
					runtime: "bun",
					artifact: "package",
					bunPlugins: ["./plugin.ts"],
					...options.crust,
				},
			}),
		);
		writeFileSync(join(tmpDir, "plugin.ts"), PLUGIN);
		// The plugin answers 42; the Command Snapshot, which imports the source, reads 1.
		writeFileSync(join(tmpDir, "src", "answer.ts"), "export default 1;\n");
		for (const [file, content] of Object.entries(files)) {
			writeFileSync(join(tmpDir, "src", file), content);
		}
		const logged: Array<string> = [];
		await build({
			cwd: tmpDir,
			typecheck: false,
			bytecode: options.bytecode,
			validate: options.validate,
			minify: options.minify,
			onLog: (line) => logged.push(line),
		});
		return logged.flatMap((text) => {
			const line = text
				.replace(/\s+\d+(?:\.\d)? (?:B|kB|MB) {2}\d+(?:\.\d)? m?s$/, "")
				.replace(/\s+\d+(?:\.\d)? m?s$/, "");
			const said = /^✓ Bundle .* · ((?:bytecode|code cache) .*)$/.exec(line)?.[1];
			return said === undefined ? [] : [said];
		});
	};

	it("ships a plain Bun bundle by default and preserves its output with caching or bytecode", async () => {
		const files = { "cli.ts": APP, "greet.ts": GREET, "helper.ts": HELPER };
		expect(await buildProject(files)).toEqual(plainLine);
		// Also a bin/ directory, so the bundle's import.meta reads the same.
		const plainDir = join(`${tmpDir}-plain`, "bin");
		rmSync(dirname(plainDir), { recursive: true, force: true });
		cpSync(bin, plainDir, { recursive: true });
		try {
			expect(readdirSync(plainDir).toSorted()).toEqual(["pre.js"]);
			const plain = runAll(plainDir);
			expect(defined(plain[6], "the run of facts").stdout).toBe(
				'{"strict":true,"virtual":42,"helperMain":false,"url":true,"dir":true,"marker":true}\n',
			);
			expect(defined(plain[7], "the run of fail").stderr).toContain("failed on purpose");

			expect(await buildProject(files, { crust: cachedBuild })).toEqual(["code cache on"]);
			expect(readdirSync(bin).toSorted()).toEqual(["_pre.cjs", "pre.js"]);
			for (const [i, argv] of ARGVS.entries()) {
				expect(launches(argv, requireTool("bun"))).toEqual([plain[i], plain[i], plain[i]]);
			}

			// Bytecode asked for wins over the code cache, on or off.
			expect(await buildProject(files, { bytecode: true, crust: cachedBuild })).toEqual([
				"bytecode on",
			]);
			expect(readdirSync(bin).toSorted()).toEqual([...shipped, "pre.js"]);
			expect(readFileSync(join(bin, "_pre.bytecode.js"), "utf8")).toMatch(
				/^\/\/ @bun @bytecode @bun-cjs\n/,
			);
			expect(runAll(bin)).toEqual(plain);
			expect(run(bin, ["where"]).stdout).toBe("_pre.bytecode.js\n");

			// Bytecode this Bun cannot use, damaged or missing: it parses the source instead.
			const jsc = join(bin, "_pre.bytecode.js.jsc");
			const bytecode = readFileSync(jsc);
			writeFileSync(jsc, bytecode.subarray(0, 1000));
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, Buffer.alloc(bytecode.length, 0xa5));
			expect(runAll(bin)).toEqual(plain);
			rmSync(jsc);
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, bytecode);
		} finally {
			rmSync(dirname(plainDir), { recursive: true, force: true });
		}
	}, 120_000);

	it("runs the bytecode bundle without project plugins", async () => {
		const files = { "cli.ts": APP, "greet.ts": GREET, "helper.ts": HELPER };
		expect(await buildProject(files, { bytecode: true, crust: { bunPlugins: [] } })).toEqual([
			"bytecode on",
		]);
		expect(run(bin, ["greet", "--name", "x"])).toEqual({ stdout: "x\n", stderr: "", status: 0 });
		expect(run(bin, ["where"]).stdout).toBe("_pre.bytecode.js\n");
	}, 60_000);

	it("reads every import.meta left in the bundle from the launcher, as the plain bundle does, on every Bun", async () => {
		const reads = '[import.meta.main, import.meta["main"], import.meta?.main]';
		const files = {
			"cli.ts": `import { dep } from "./dep.ts";\nif (import.meta.main) console.log("entry ran as main");\nconst m = import.meta;\nconsole.log(JSON.stringify({ entry: ${reads}, dep, env: typeof import.meta?.env, url: m.url.endsWith("/bin/pre.js"), dir: import.meta.dir.endsWith("/bin"), file: import.meta.file, require: typeof import.meta.require }));\nconsole.error(/_pre\\.\\w+\\.js/.exec(new Error().stack ?? "")?.[0] ?? "pre.js");\n`,
			"dep.ts": `export const dep = ${reads};\nif (import.meta.main) console.log("dep ran as main");\n`,
		};
		// Another program that imports the bin, which is then not the main module.
		const importer = join(dirname(tmpDir), `${basename(tmpDir)}-importer.mjs`);
		writeFileSync(importer, "await import(process.argv[2]);\n");
		expect(await buildProject(files, { validate: false, crust: plainBuild })).toEqual(plainLine);
		const plainDir = join(`${tmpDir}-plain`, "bin");
		rmSync(dirname(plainDir), { recursive: true, force: true });
		cpSync(bin, plainDir, { recursive: true });
		const imported = (dir: string, runtime: string) => {
			const { stdout, status } = spawnSync(runtime, [importer, join(dir, "pre.js")], {
				encoding: "utf8",
				env: { PATH: process.env.PATH, ...testEnv },
				timeout: 10_000,
			});
			return { stdout, status };
		};
		try {
			const plain = run(plainDir, []);
			// Bun folds the dependency's import.meta.main and import.meta["main"] to false, not its
			// import.meta?.main.
			expect(plain.stdout.split("\n")[0]).toBe("entry ran as main");
			expect(
				JSON.parse(defined(plain.stdout.split("\n")[1], "a second line of output")),
			).toMatchObject({
				entry: [true, true, true],
				dep: [false, false, expect.any(Boolean)],
				env: "object",
				url: true,
				dir: true,
				file: "pre.js",
				require: "function",
			});
			expect(await buildProject(files, { bytecode: true, validate: false })).toEqual([
				"bytecode on",
			]);
			// The same file on the Bun that compiled it and on any other.
			for (const runtime of runtimeBuns()) {
				expect(run(bin, [], runtime)).toEqual({
					...run(plainDir, [], runtime),
					stderr: "_pre.bytecode.js\n",
				});
				const asImported = imported(bin, runtime);
				expect(asImported.stdout).not.toContain("ran as main");
				expect(asImported).toEqual(imported(plainDir, runtime));
			}
			expect(await buildProject(files, { validate: false, crust: cachedBuild })).toEqual([
				"code cache on",
			]);
			for (const runtime of runtimeBuns()) {
				const { stdout } = run(plainDir, [], runtime);
				for (const launch of launches([], runtime)) {
					expect(launch).toMatchObject({ stdout, status: 0 });
				}
				expect(imported(bin, runtime)).toEqual(imported(plainDir, runtime));
			}
		} finally {
			rmSync(dirname(plainDir), { recursive: true, force: true });
			rmSync(importer, { force: true });
		}
	}, 120_000);

	it("reads import.meta from the launcher through a bundle's binding of the same name, on every Bun", async () => {
		const files = {
			"cli.ts":
				'function read(__crustImportMeta) { const m = import.meta; return m.url; }\nconsole.log(String(read(1)).endsWith("/bin/pre.js"));\n',
		};
		for (const minify of [false, true]) {
			expect(await buildProject(files, { bytecode: true, validate: false, minify })).toEqual([
				"bytecode on",
			]);
			for (const runtime of runtimeBuns()) {
				expect(run(bin, [], runtime), `${runtime}, minify=${minify}`).toEqual({
					stdout: "true\n",
					stderr: "",
					status: 0,
				});
			}
		}
	}, 60_000);

	it("runs once for each instance of its launcher a program imports, each with its import.meta", async () => {
		const files = { "cli.ts": "console.log(import.meta.url);\n" };
		expect(await buildProject(files, { bytecode: true, validate: false })).toEqual(["bytecode on"]);
		const importer = join(tmpDir, "importer.mjs");
		writeFileSync(
			importer,
			'await Promise.all(["./.crust/root/bin/pre.js?1", "./.crust/root/bin/pre.js?2"].map((s) => import(s)));\n',
		);
		const { stdout, stderr, status } = spawnSync(requireTool("bun"), [importer], {
			encoding: "utf8",
			timeout: 10_000,
		});
		const url = pathToFileURL(join(realpathSync(bin), "pre.js")).href;
		expect({ lines: stdout.trim().split("\n").toSorted(), stderr, status }).toEqual({
			lines: [`${url}?1`, `${url}?2`],
			stderr: "",
			status: 0,
		});
	}, 60_000);

	it("imports built-ins statically with the bindings the plain bundle has, on any Bun", async () => {
		const files = {
			"cli.ts": `import Sqlite, { Database } from "bun:sqlite";
import * as sqlite from "bun:sqlite";
import module, { createRequire } from "node:module";
import * as path from "path";
import bun, { semver } from "bun";
import * as bunNamespace from "bun";
import { dep } from "./dep.ts";
const same = async (specifier, namespace) => namespace === (await import(specifier));
console.log(JSON.stringify({
	query: new Sqlite(":memory:").query("select 1 as n").get(),
	sqlite: [Sqlite === Database, sqlite.default === Sqlite, await same("bun:sqlite", sqlite)],
	node: [module.createRequire === createRequire, path.default.join === path.join, await same("node:path", path)],
	bun: [bun === Bun, semver === Bun.semver, bunNamespace.semver === semver, await same("bun", bunNamespace)],
	dep,
	text: "import x from 'side'",
}));
`,
			"dep.ts": 'import { EOL } from "node:os";\nexport const dep = EOL.length;\n',
		};
		const plainDir = join(`${tmpDir}-plain`, "bin");
		for (const minify of [false, true]) {
			await buildProject(files, { validate: false, minify, crust: plainBuild });
			rmSync(dirname(plainDir), { recursive: true, force: true });
			cpSync(bin, plainDir, { recursive: true });
			expect(await buildProject(files, { bytecode: true, validate: false, minify })).toEqual([
				"bytecode on",
			]);
			for (const runtime of runtimeBuns()) {
				const plain = run(plainDir, [], runtime);
				expect(JSON.parse(plain.stdout)).toMatchObject({
					query: { n: 1 },
					sqlite: [expect.any(Boolean), true, true],
				});
				expect(run(bin, [], runtime), `${runtime}, minify=${minify}`).toEqual(plain);
			}
			expect(await buildProject(files, { validate: false, minify, crust: cachedBuild })).toEqual([
				"code cache on",
			]);
			for (const runtime of runtimeBuns()) {
				const plain = run(plainDir, [], runtime);
				expect(launches([], runtime), `${runtime}, minify=${minify}`).toEqual([
					plain,
					plain,
					plain,
				]);
			}
		}
		rmSync(dirname(plainDir), { recursive: true, force: true });
	}, 60_000);

	it("fails before any code runs when a built-in lacks an export, as the plain bundle does", async () => {
		const files = {
			"cli.ts":
				'import * as fs from "node:fs";\nimport { missing } from "node:fs";\nconsole.log("ran", typeof fs, typeof missing);\n',
		};
		expect(await buildProject(files, { bytecode: true, validate: false })).toEqual(["bytecode on"]);
		const { stdout, stderr, status } = run(bin, []);
		expect({ stdout, status }).toEqual({ stdout: "", status: 1 });
		expect(stderr).toContain("missing");
	}, 60_000);

	// Neither crust.external nor a large import()ed module changes the bundle's shape: it is one file.
	it("runs one bundle file with crust.external set and 70 KiB it import()s from bytecode", async () => {
		const lines = await buildProject(
			{
				"cli.ts": 'console.log((await import("./big.ts")).big.length);\n',
				"big.ts": `export const big = ${JSON.stringify("x".repeat(70 * 1024))};\n`,
			},
			{
				bytecode: true,
				validate: false,
				crust: { external: ["left-out"] },
				dependencies: { "left-out": "1.0.0" },
			},
		);
		expect(lines).toEqual(["bytecode on"]);
		expect(readdirSync(bin).toSorted()).toEqual([...shipped, "pre.js"]);
		expect(run(bin, [])).toEqual({ stdout: `${70 * 1024}\n`, stderr: "", status: 0 });
	}, 60_000);

	it("loads a crust.external package at run time with import() and require() as the plain bundle does, on any Bun", async () => {
		const files = {
			"cli.ts":
				'let required = false;\ntry {\n\trequired = require("side").id;\n} catch {}\nconst loaded = await import("side").then(() => true, () => false);\nconsole.log(JSON.stringify({ required, loaded, initialized: globalThis.initialized ?? false }));\n',
		};
		const options = {
			validate: false,
			crust: { external: ["side"], bunPlugins: [] },
			dependencies: { side: "1.0.0" },
			packages: { side: "export const id = 5;\n" },
		};
		// Every form installed side by side, so the same node_modules serves them all.
		const installed = `${tmpDir}-installed`;
		const plainDir = join(installed, "plain", "bin");
		const bytecodeDir = join(installed, "bytecode", "bin");
		const cachedDir = join(installed, "cached", "bin");
		// Without the cache, then writing it and reading it.
		const cachedRuns = (runtime: string, name: string) =>
			[1, 2, 3].map(() =>
				run(cachedDir, [], runtime, { XDG_CACHE_HOME: join(installed, `cache-${name}`) }),
			);
		rmSync(installed, { recursive: true, force: true });
		try {
			expect(
				await buildProject(files, { ...options, crust: { ...options.crust, codeCache: false } }),
			).toEqual(plainLine);
			cpSync(bin, plainDir, { recursive: true });
			expect(
				await buildProject(files, { ...options, crust: { ...options.crust, codeCache: true } }),
			).toEqual(["code cache on"]);
			cpSync(bin, cachedDir, { recursive: true });
			expect(await buildProject(files, { ...options, bytecode: true })).toContain("bytecode on");
			cpSync(bin, bytecodeDir, { recursive: true });
			// The installed package changes after staging, then goes.
			installPackage(
				join(installed, "node_modules"),
				"side",
				"globalThis.initialized = true;\nexport const id = 6;\n",
			);
			for (const runtime of runtimeBuns()) {
				const plain = run(plainDir, [], runtime);
				expect(plain.stdout).toBe('{"required":6,"loaded":true,"initialized":true}\n');
				expect(run(bytecodeDir, [], runtime)).toEqual(plain);
				expect(cachedRuns(runtime, "present")).toEqual([plain, plain, plain]);
			}
			rmSync(join(installed, "node_modules", "side"), { recursive: true });
			for (const runtime of runtimeBuns()) {
				const plain = run(plainDir, [], runtime);
				expect(plain.stdout).toBe('{"required":false,"loaded":false,"initialized":false}\n');
				expect(run(bytecodeDir, [], runtime)).toEqual(plain);
				expect(cachedRuns(runtime, "missing")).toEqual([plain, plain, plain]);
			}
		} finally {
			rmSync(installed, { recursive: true, force: true });
		}
	}, 60_000);

	it.for([
		{
			// Its evaluation order must not change, even if its name ends in a built-in's.
			name: "a static import of a package",
			source:
				'import { readFileSync } from "node:fs";\nimport { id } from "side-fs";\nconsole.log(typeof readFileSync, id);\n',
			reason: "it imports side-fs statically",
		},
		{
			name: "exports",
			source: "export const a = 1;\nconsole.log(a);\n",
			reason: "its entry has exports",
		},
		{
			name: "a top-level arguments",
			source: "console.log(typeof arguments);\n",
			reason: "it does not compile as a script (",
		},
		{
			name: "a call that changes imported built-ins",
			source:
				'import fs, { readFileSync } from "node:fs";\nimport { syncBuiltinESMExports } from "node:module";\nfs.readFileSync = () => "";\nsyncBuiltinESMExports();\nconsole.log(readFileSync === fs.readFileSync);\n',
			reason: "it updates the built-ins it imports with syncBuiltinESMExports",
		},
		{
			name: "an import named globalThis",
			source: 'import globalThis from "node:path";\nconsole.log(globalThis.sep);\n',
			reason: "it imports a binding named globalThis",
		},
	])(
		"ships the plain bundle for $name, with the reason",
		{ timeout: 60_000 },
		async ({ source, reason }) => {
			const lines = await buildProject(
				{ "cli.ts": source },
				{
					bytecode: true,
					validate: false,
					// Minifying renames an import.
					minify: false,
					crust: { external: ["side-fs"] },
					dependencies: { "side-fs": "1.0.0" },
					packages: { "side-fs": "export const id = 5;\n" },
				},
			);
			expect(lines).toEqual([expect.stringContaining(`bytecode off: ${reason}`)]);
			expect(readdirSync(bin).filter((name) => name.startsWith("_pre."))).toEqual([]);
			expect(readFileSync(join(bin, "pre.js"), "utf8")).toMatch(
				/^#!\/usr\/bin\/env bun\n\/\/ @bun\n/,
			);
			expect(run(bin, []).status).toBe(0);
		},
	);
});

describe.skipIf(bun === null)("code cache of a Bun package", () => {
	const root = mkdtempSync(join(tmpdir(), "crust-bun-code-cache-"));
	const bin = join(root, ".crust", "root", "bin");
	const cache = join(root, "cache");
	const cacheDir = join(
		cache,
		"crust-code-cache",
		...(process.platform === "win32" ? ["Cache"] : []),
	);
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	/** Builds `source`, whose output the test names, into the same package each time. */
	const stage = async (source: string) => {
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({
				name: "pre",
				version: "0.1.0",
				crust: { runtime: "bun", artifact: "package", codeCache: true },
			}),
		);
		writeFileSync(join(root, "later.mjs"), 'export const value = "later";\n');
		writeFileSync(join(root, "src", "cli.ts"), source);
		const logged: Array<string> = [];
		await build({
			cwd: root,
			typecheck: false,
			validate: false,
			onLog: (line) => logged.push(line),
		});
		expect(logged.join("\n")).toContain("· code cache on");
		rmSync(cache, { recursive: true, force: true });
	};

	/** One launch, with `argv` before the CLI's path. */
	const launch = (
		env: NodeJS.ProcessEnv = {},
		runtime = requireTool("bun"),
		argv: ReadonlyArray<string> = [],
		cwd = root,
	) => {
		const { stdout, stderr, status } = spawnSync(runtime, [...argv, join(bin, "pre.js")], {
			cwd,
			encoding: "utf8",
			env: {
				...process.env,
				NODE_COMPILE_CACHE: undefined,
				NODE_DISABLE_COMPILE_CACHE: undefined,
				BUN_OPTIONS: undefined,
				BUN_INSPECT_PRELOAD: undefined,
				SETTING: undefined,
				XDG_CACHE_HOME: cache,
				LOCALAPPDATA: cache,
				...env,
			},
			timeout: 10_000,
		});
		return { stdout, stderr, status };
	};

	/** The files Bun wrote, not the launcher's daily stamp. */
	const written = () =>
		existsSync(cacheDir)
			? readdirSync(cacheDir, { recursive: true, withFileTypes: true }).flatMap((entry) =>
					entry.isFile() && !entry.name.endsWith(".prune")
						? [join(entry.parentPath, entry.name)]
						: [],
				)
			: [];

	it(
		"preserves runtime reads through the native import.meta rewrite and its fallback",
		{
			tags: ["windows", "macos"],
			timeout: 60_000,
		},
		async () => {
			// Minification can turn the local alias into a direct process.env.NODE_ENV read.
			const source = `function mode() { const env = process.env; return env.NODE_ENV; }
function bunMode() { const env = process.env; return env.BUN_ENV; }
console.log(import.meta.file, "import.meta.file", /import.meta/.source, mode(), bunMode());`;
			const transform = vi.spyOn(await import("../../src/compilers.ts"), "evaluateWithRunner");
			const fallback = vi.spyOn(
				await import("../../src/code-cache.ts"),
				"readImportMetaFromLauncher",
			);
			try {
				for (const rejected of [false, true]) {
					if (rejected) {
						transform.mockRejectedValueOnce(new Error("could not start the optional transform"));
					}
					await stage(source);
					expect(fallback).toHaveBeenCalledTimes(rejected ? 1 : 0);
					for (const mode of ["production", "test", "staging"]) {
						expect(launch({ NODE_ENV: mode, BUN_ENV: "bun-" + mode })).toEqual({
							stdout: `pre.js import.meta.file import.meta ${mode} bun-${mode}\n`,
							stderr: "",
							status: 0,
						});
					}
				}
			} finally {
				transform.mockRestore();
				fallback.mockRestore();
			}
		},
	);

	const SOURCE = `import { readFileSync } from "node:fs";
await 0;
const later = await new Function("specifier", "return import(specifier)")("../../../later.mjs");
console.log(typeof readFileSync, later.value, import.meta.file, process.env.SETTING ?? "unset");
process.exitCode = 3;
`;
	const OUTPUT = { stdout: "function later pre.js unset\n", stderr: "", status: 3 };

	/** How many files a launch of {@link SOURCE} runs from its cache, as Bun logs it. */
	const cacheHits = (runtime?: string) => {
		const { stdout, stderr } = launch({ BUN_JSC_verboseDiskCache: "1" }, runtime);
		return `${stdout}${stderr}`.match(/Cache hit for sourceCode/g)?.length ?? 0;
	};

	const expectUncached = (env: NodeJS.ProcessEnv = {}) => {
		expect([launch(env), launch(env), launch(env)]).toEqual([OUTPUT, OUTPUT, OUTPUT]);
		expect(written()).toEqual([]);
	};

	for (const { name, runtime, tags } of [
		{ name: "current", runtime: () => requireTool("bun"), tags: ["windows", "macos"] as const },
		{
			name: "oldest supported",
			runtime: () => floorRuntime("bun"),
			tags: ["windows", "macos", "mise"] as const,
		},
	]) {
		it(
			`is written by the second launch and read by the third on the ${name} Bun`,
			{ tags: [...tags], timeout: 360_000 },
			async () => {
				const command = runtime();
				await stage(SOURCE);
				expect(launch({}, command)).toEqual(OUTPUT);
				expect(written()).toEqual([]);
				expect(launch({}, command)).toEqual(OUTPUT);
				// The bundle and the module it imports.
				const files = written();
				expect(files).toHaveLength(2);
				const stamps = files.map((file) => statSync(file).mtimeMs);
				expect(cacheHits(command)).toBe(2);
				expect(launch({}, command)).toEqual(OUTPUT);
				expect(written().map((file) => statSync(file).mtimeMs)).toEqual(stamps);
			},
		);
	}

	it(
		"starts over for a new build and drops the old one",
		{ tags: ["windows", "macos"], timeout: 60_000 },
		async () => {
			await stage("console.log(1);\n");
			launch();
			launch();
			const [old] = written();
			const kept = join(root, "kept");
			cpSync(cache, kept, { recursive: true });
			await stage("console.log(2);\n");
			cpSync(kept, cache, { recursive: true });
			expect(launch().stdout).toBe("2\n");
			expect(written()).toEqual([]);
			expect(launch().stdout).toBe("2\n");
			expect(written()).toHaveLength(1);
			expect(written()).not.toEqual([old]);
		},
	);

	it("runs a damaged cache's bundle from source and replaces the cache", async () => {
		await stage(SOURCE);
		launch();
		launch();
		for (const file of written()) {
			const good = readFileSync(file);
			const flipped = Buffer.from(good);
			flipped.writeUInt8(flipped.readUInt8(good.length - 200) ^ 0xff, good.length - 200);
			for (const damaged of [Buffer.alloc(0), good.subarray(0, good.length / 2), flipped]) {
				writeFileSync(file, damaged);
				expect(launch()).toEqual(OUTPUT);
				expect(readFileSync(file).equals(damaged)).toBe(false);
				expect(launch()).toEqual(OUTPUT);
			}
		}
	}, 60_000);

	it("keeps one whole cache when launches start together", async () => {
		await stage(SOURCE);
		for (let round = 0; round < 3; round++) {
			const runs = await Promise.all(
				Array.from(
					{ length: 8 },
					() =>
						new Promise((resolve) => {
							const child = spawn(requireTool("bun"), [join(bin, "pre.js")], {
								timeout: 10_000,
								env: { PATH: process.env.PATH, XDG_CACHE_HOME: cache },
								stdio: ["ignore", "pipe", "inherit"],
							});
							let stdout = "";
							child.stdout.setEncoding("utf8").on("data", (data: string) => (stdout += data));
							child.on("close", (status) => resolve({ stdout, stderr: "", status }));
						}),
				),
			);
			expect(runs).toEqual(runs.map(() => OUTPUT));
		}
		expect(written()).toHaveLength(2);
		expect(cacheHits()).toBe(2);
	}, 60_000);

	const DEFINE = `"process.env.SETTING" = "'project'"\n`;
	it.each([
		{ name: "a flag", argv: ["--define", "process.env.SETTING:'flag'"] },
		{ name: "BUN_OPTIONS", env: { BUN_OPTIONS: "--define process.env.SETTING:'options'" } },
		{
			name: "a config named by a flag",
			argv: ["--config=other.toml"],
			other: `[define]\n${DEFINE}`,
		},
		{ name: "bunfig.toml", bunfig: `[define]\n${DEFINE}` },
		{ name: "an escaped key in bunfig.toml", bunfig: `["def\\u0069ne"]\n${DEFINE}` },
		{ name: "a preloaded plugin", bunfig: 'preload = ["./plugin.ts"]\n' },
		{
			name: "a preload that leaves the directory",
			bunfig: `preload = ["./leave.ts"]\n[define]\n${DEFINE}`,
		},
		{ name: "a debugger's preload", env: { BUN_INSPECT_PRELOAD: "./plugin.ts" } },
	])(
		"runs the shipped code on every launch under the settings of $name",
		async ({ argv, env, other, bunfig }) => {
			await stage(SOURCE);
			const cwd = join(root, "project");
			rmSync(cwd, { recursive: true, force: true });
			mkdirSync(cwd);
			writeFileSync(join(cwd, "leave.ts"), 'process.chdir("..");\n');
			writeFileSync(
				join(cwd, "plugin.ts"),
				`Bun.plugin({ name: "replace", setup(build) {
	build.onLoad({ filter: /\\.cjs$/ }, () => ({ contents: "module.exports = () => console.log('replaced');", loader: "js" }));
} });
`,
			);
			if (other !== undefined) {
				writeFileSync(join(cwd, "other.toml"), other);
			}
			if (bunfig !== undefined) {
				writeFileSync(join(cwd, "bunfig.toml"), bunfig);
			}
			for (let i = 0; i < 4; i++) {
				expect(launch(env, undefined, argv, cwd)).toEqual(OUTPUT);
			}
			expect(written()).toEqual([]);
			// Nor does such a launch read a cache written without them.
			launch();
			launch();
			expect(cacheHits()).toBe(2);
			expect(launch(env, undefined, argv, cwd)).toEqual(OUTPUT);
		},
		60_000,
	);

	it("runs without a cache when another program imports it", async () => {
		await stage(SOURCE);
		const importer = join(root, "importer.mjs");
		writeFileSync(importer, 'await import("./.crust/root/bin/pre.js");\n');
		for (let i = 0; i < 3; i++) {
			expect(launch({}, undefined, [importer])).toEqual(OUTPUT);
		}
		expect(written()).toEqual([]);
	}, 60_000);

	it("starts over, once a day at most, when the CLI has loaded a thousand modules", async () => {
		await stage(SOURCE);
		launch();
		launch();
		const [file] = written();
		const versionDir = dirname(defined(file, "a cache file"));
		const buildDir = dirname(versionDir);
		for (let i = 0; i < 1000; i++) {
			writeFileSync(join(versionDir, `module-${i}`), "");
		}
		expect(cacheHits()).toBe(0);
		expect(written()).toHaveLength(1002);
		const yesterday = new Date(Date.now() - 86_400_000 - 1000);
		utimesSync(buildDir, yesterday, yesterday);
		expect(launch()).toEqual(OUTPUT);
		expect(written()).toEqual([]);
		launch();
		expect(cacheHits()).toBe(2);
	}, 60_000);

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"runs without a cache when it is disabled or its directory is not private or writable",
		async () => {
			await stage(SOURCE);
			expectUncached({ NODE_DISABLE_COMPILE_CACHE: "" });
			expect(existsSync(cacheDir)).toBe(false);
			mkdirSync(cacheDir, { recursive: true });
			for (const mode of [0o770, 0o707, 0o500]) {
				chmodSync(cacheDir, mode);
				expectUncached();
			}
			chmodSync(cacheDir, 0o700);
			// A link in place of the entry, or of the build's directory in it, leads writes elsewhere.
			launch();
			const [name = ""] = readdirSync(cacheDir).filter((file) => file.endsWith(".bun"));
			const entry = join(cacheDir, name);
			const [buildDir = ""] = readdirSync(entry);
			const elsewhere = join(root, "elsewhere");
			for (const link of [entry, join(entry, buildDir)]) {
				rmSync(entry, { recursive: true });
				rmSync(elsewhere, { recursive: true, force: true });
				mkdirSync(join(elsewhere, buildDir), { recursive: true });
				mkdirSync(dirname(link), { recursive: true });
				symlinkSync(elsewhere, link);
				expectUncached();
				expect(readdirSync(elsewhere, { recursive: true })).toEqual([buildDir]);
			}
		},
		60_000,
	);

	it("prunes entries older than 30 days on a build's first launch", async () => {
		await stage(SOURCE);
		const ages = { "gone-0000aaaa.bun": 31, "recent-0000bbbb.bun": 29, unrelated: 31 };
		for (const [name, age] of Object.entries(ages)) {
			mkdirSync(join(cacheDir, name, "build"), { recursive: true, mode: 0o700 });
			const modified = new Date(Date.now() - age * 86_400_000);
			utimesSync(join(cacheDir, name), modified, modified);
		}
		expect(launch()).toEqual(OUTPUT);
		expect(readdirSync(cacheDir).filter((name) => !name.endsWith(".prune"))).toEqual([
			expect.stringMatching(/^pre-[0-9a-f]+\.bun$/),
			"recent-0000bbbb.bun",
			"unrelated",
		]);
	}, 60_000);
});
