import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { JsonObject } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import { defined, requireTool } from "../tests/helpers.ts";
import { build } from "./build.ts";

const bun = which("bun");

/** PATH alone, plus `PRE_SLOW` naming the launcher directory whose app is to wait. */
function launcherEnv(slow: string | undefined): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { PATH: process.env.PATH };
	if (slow !== undefined) {
		env.PRE_SLOW = slow;
	}
	return env;
}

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

const packageDir = (name: string) => {
	let dir = dirname(fileURLToPath(import.meta.resolve(name)));
	while (!existsSync(join(dir, "package.json"))) {
		dir = dirname(dir);
	}
	return dir;
};

/**
 * An app with a top-level await, a lazily loaded command module, and a `where` command naming the
 * bundle form it runs in (from its stack), which no other command prints.
 */
const APP = `import { Crust, defineCommand } from "@crustjs/core";
import { help, version } from "@crustjs/extensions";
import { greet } from "./greet.ts";
import virtual from "./answer.ts";
import { helperMain } from "./helper.ts";
await Promise.resolve();
const strict = (function () { return this === undefined; })();
const where = defineCommand("where", { description: "Where" }, (c) => c.action(({ stdout }) => stdout(/_pre\\.\\w+\\.js/.exec(new Error().stack ?? "")?.[0] ?? "pre.js")));
const facts = defineCommand("facts", { description: "Facts" }, (c) => c.action(({ stdout }) => stdout(JSON.stringify({ strict, virtual, helperMain, url: import.meta.url.endsWith("/bin/pre.js"), dir: import.meta.dir.endsWith("/bin"), marker: typeof __CRUST_BUILT__ !== "undefined" }))));
const fail = defineCommand("fail", { description: "Fail" }, (c) => c.action(() => { throw new Error("failed on purpose"); }));
await new Crust("pre", { description: "Bytecode test" }).extend(help(), version("1.2.3")).add(greet).add(where).add(facts).add(fail).execute();
`;
const GREET = `import { defineCommand } from "@crustjs/core";
export const greet = defineCommand("greet", { description: "Greet" }, (c) => c.flags({ name: { type: "string", default: "anon", description: "Name" } }).action(({ flags, stdout }) => stdout(flags.name)));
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
const run = (dir: string, args: ReadonlyArray<string>, command = requireTool("bun")) => {
	const { stdout, stderr, status } = spawnSync(command, [join(dir, "pre.js"), ...args], {
		encoding: "utf8",
		env: { PATH: process.env.PATH },
		stdio: ["ignore", "pipe", "pipe"],
		timeout: 10_000,
	});
	return { stdout, stderr, status };
};

const runAll = (dir: string) => ARGVS.map((argv) => run(dir, argv));

/** The file URL of the `pre.js` launcher in `dir`. */
const launcherUrl = (dir: string) => pathToFileURL(join(dir, "pre.js")).href;

describe.skipIf(bun === null || process.platform === "win32")("bytecode for a Bun package", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-bytecode-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const shipped = ["_pre.bytecode.js", "_pre.bytecode.js.jsc", "_pre.esm.js"];

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	/** Builds the project with `files` in `src/`; returns the build's command rows, its Commands line when one reason keeps every module eager, and what its Bundle line says of bytecode. */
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
		mkdirSync(join(tmpDir, "node_modules", "@crustjs"), { recursive: true });
		for (const name of ["@crustjs/core", "@crustjs/extensions"]) {
			symlinkSync(packageDir(name), join(tmpDir, "node_modules", name), "dir");
		}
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
			if (/^! Commands |^[│ ]*[┌├└─] [○●·] /.test(line)) {
				return [line.replaceAll(/ {2,}/g, "  ")];
			}
			const said = /^✓ Bundle .* · (bytecode .*)$/.exec(line)?.[1];
			return said === undefined ? [] : [said];
		});
	};

	it("ships bytecode only on request and prints what the plain bundle prints, on any Bun", async () => {
		const files = { "cli.ts": APP, "greet.ts": GREET, "helper.ts": HELPER };
		expect(await buildProject(files)).toEqual([
			"! Commands  all command modules kept eager · crust.bunPlugins is set",
		]);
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

			expect(await buildProject(files, { bytecode: true })).toEqual([
				"! Commands  all command modules kept eager · crust.bunPlugins is set",
				"bytecode on",
			]);
			expect(readdirSync(bin).toSorted()).toEqual([...shipped, "pre.js"]);
			expect(readFileSync(join(bin, "_pre.bytecode.js"), "utf8")).toMatch(
				/^\/\/ @bun @bytecode @bun-cjs\n/,
			);
			expect(runAll(bin)).toEqual(plain);
			expect(run(bin, ["where"]).stdout).toBe("_pre.bytecode.js\n");

			const launcher = readFileSync(join(bin, "pre.js"), "utf8");
			const bytecodeSource = readFileSync(join(bin, "_pre.bytecode.js"));

			// A damaged or missing .jsc file: Bun parses the bytecode build's source instead.
			const jsc = join(bin, "_pre.bytecode.js.jsc");
			const bytecode = readFileSync(jsc);
			writeFileSync(jsc, bytecode.subarray(0, 1000));
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, Buffer.alloc(bytecode.length, 0xa5));
			expect(runAll(bin)).toEqual(plain);
			rmSync(jsc);
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, bytecode);

			// A bytecode build that does not load runs the ESM form.
			rmSync(join(bin, "_pre.bytecode.js"));
			expect(run(bin, ["where"]).stdout).toBe("_pre.esm.js\n");
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(join(bin, "_pre.bytecode.js"), bytecodeSource);

			// Any other Bun runs the ESM form.
			const identity = /"\d+\.\d+\.\d+[^"+]*\+[0-9a-f]+"/;
			expect(launcher).toMatch(identity);
			writeFileSync(join(bin, "pre.js"), launcher.replace(identity, '"0.0.0+0"'));
			expect(run(bin, ["where"]).stdout).toBe("_pre.esm.js\n");
			expect(runAll(bin)).toEqual(plain);
		} finally {
			rmSync(dirname(plainDir), { recursive: true, force: true });
		}
	}, 120_000);

	it("runs a command module loaded on use from the bytecode build", async () => {
		// Without bundler plugins, which keep every command module eager.
		const files = { "cli.ts": APP, "greet.ts": GREET, "helper.ts": HELPER };
		expect(await buildProject(files, { bytecode: true, crust: { bunPlugins: [] } })).toEqual([
			"bytecode on",
			"┌ ○ greet  src/greet.ts",
			"├ ● where  src/cli.ts",
			"├ ● facts  src/cli.ts",
			"└ ● fail  src/cli.ts",
		]);
		expect(run(bin, ["greet", "--name", "x"])).toEqual({ stdout: "x\n", stderr: "", status: 0 });
		expect(run(bin, ["where"]).stdout).toBe("_pre.bytecode.js\n");
	}, 60_000);

	it("reads the identity of the Bun that compiles, in the directory it compiles in", async () => {
		const shimDir = mkdtempSync(join(tmpdir(), "crust-bun-shim-"));
		// The real bun inside the project; another Bun's identity anywhere else.
		writeFileSync(
			join(shimDir, "bun"),
			`#!/bin/sh\ncase "$(pwd -P)/" in '${realpathSync(tmpDir)}/'*) exec '${bun}' "$@";; esac\n` +
				`if [ "$1" = -e ]; then printf '0.0.0+0'; exit 0; fi\nexec '${bun}' "$@"\n`,
			{ mode: 0o755 },
		);
		vi.stubEnv("PATH", `${shimDir}:${process.env.PATH}`);
		try {
			expect(process.cwd().startsWith(realpathSync(tmpDir))).toBe(false);
			const where =
				'console.log(/_pre\\.\\w+\\.js/.exec(new Error().stack ?? "")?.[0] ?? "pre.js");\n';
			expect(await buildProject({ "cli.ts": where }, { bytecode: true, validate: false })).toEqual([
				"bytecode on",
			]);
		} finally {
			vi.unstubAllEnvs();
			rmSync(shimDir, { recursive: true, force: true });
		}
		expect(run(bin, []).stdout).toBe("_pre.bytecode.js\n");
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
		expect(await buildProject(files, { validate: false })).toEqual([]);
		const plainDir = join(`${tmpDir}-plain`, "bin");
		rmSync(dirname(plainDir), { recursive: true, force: true });
		cpSync(bin, plainDir, { recursive: true });
		const imported = (dir: string, runtime: string) => {
			const { stdout, status } = spawnSync(runtime, [importer, join(dir, "pre.js")], {
				encoding: "utf8",
				env: { PATH: process.env.PATH },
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
			const buns = runtimeBuns();
			for (const runtime of buns) {
				// The bytecode form on the Bun that compiled it, the ESM form on any other.
				const form = runtime === bun ? "_pre.bytecode.js" : "_pre.esm.js";
				expect(run(bin, [], runtime)).toEqual({
					...run(plainDir, [], runtime),
					stderr: `${form}\n`,
				});
				const asImported = imported(bin, runtime);
				expect(asImported.stdout).not.toContain("ran as main");
				expect(asImported).toEqual(imported(plainDir, runtime));
			}
			const launcher = readFileSync(join(bin, "pre.js"), "utf8");
			const identity = /"\d+\.\d+\.\d+[^"+]*\+[0-9a-f]+"/;
			expect(launcher).toMatch(identity);
			writeFileSync(join(bin, "pre.js"), launcher.replace(identity, '"0.0.0+0"'));
			expect(run(bin, [])).toEqual({ ...plain, stderr: "_pre.esm.js\n" });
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
				expect({ minify, ...run(bin, [], runtime) }).toEqual({
					minify,
					stdout: "true\n",
					stderr: "",
					status: 0,
				});
			}
		}
	}, 60_000);

	it("gives each launcher a program imports at once its own import.meta in the ESM form", async () => {
		// The app waits when PRE_SLOW names its directory, so the other launchers run meanwhile.
		const files = {
			"cli.ts":
				"if (process.env.PRE_SLOW === import.meta.dir) await new Promise((resolve) => setTimeout(resolve, 200));\nconsole.log(import.meta.url);\n",
		};
		expect(await buildProject(files, { bytecode: true, validate: false })).toEqual(["bytecode on"]);
		const launcher = readFileSync(join(bin, "pre.js"), "utf8");
		const identity = /"\d+\.\d+\.\d+[^"+]*\+[0-9a-f]+"/;
		expect(launcher).toMatch(identity);
		writeFileSync(join(bin, "pre.js"), launcher.replace(identity, '"0.0.0+0"'));
		// Two packages; the second's path has a space and a %, and is also reached through a bin link.
		const a = join(`${tmpDir}-a`, "bin");
		const b = join(`${tmpDir}-b %25`, "bin");
		const link = join(`${tmpDir}-a`, "node_modules", ".bin", "pre");
		const importer = join(`${tmpDir}-a`, "importer.mjs");
		try {
			for (const dir of [a, b]) {
				rmSync(dirname(dir), { recursive: true, force: true });
				cpSync(bin, dir, { recursive: true });
			}
			mkdirSync(dirname(link), { recursive: true });
			symlinkSync(join(b, "pre.js"), link);
			writeFileSync(
				importer,
				'await Promise.all(process.argv.slice(2).map((specifier) => import(specifier)));\nconsole.log(`left ${globalThis[Symbol.for("crust.importMeta")]?.size ?? 0}`);\n',
			);
			const imported = (specifiers: Array<string>, slow?: string) => {
				const { stdout, stderr, status } = spawnSync(
					requireTool("bun"),
					[importer, ...specifiers],
					{
						encoding: "utf8",
						env: launcherEnv(slow),
						timeout: 10_000,
					},
				);
				return { lines: stdout.trim().split("\n").toSorted(), stderr, status };
			};
			const both = {
				lines: [launcherUrl(a), launcherUrl(b), "left 0"].toSorted(),
				stderr: "",
				status: 0,
			};
			expect(imported([launcherUrl(a), launcherUrl(b)])).toEqual(both);
			expect(imported([launcherUrl(a), launcherUrl(b)], a)).toEqual(both);
			expect(imported([launcherUrl(a), pathToFileURL(link).href], b)).toEqual(both);
			// Static imports of both from one module, on every Bun.
			const staticImporter = join(`${tmpDir}-a`, "static.mjs");
			writeFileSync(
				staticImporter,
				`import ${JSON.stringify(launcherUrl(a))};\nimport ${JSON.stringify(launcherUrl(b))};\nconsole.log(\`left \${globalThis[Symbol.for("crust.importMeta")]?.size ?? 0}\`);\n`,
			);
			for (const runtime of runtimeBuns()) {
				for (const slow of [undefined, a, b]) {
					const { stdout, stderr, status } = spawnSync(runtime, [staticImporter], {
						encoding: "utf8",
						env: launcherEnv(slow),
						timeout: 10_000,
					});
					expect({ lines: stdout.trim().split("\n").toSorted(), stderr, status }).toEqual(both);
				}
			}
			// The same package four times: once per instance of its launcher, as the plain bundle runs.
			const specifiers = ["./bin/pre.js?1", "./bin/pre.js?2", "./bin/pre.js", launcherUrl(a)];
			expect(imported(specifiers)).toEqual({
				lines: [`${launcherUrl(a)}?1`, `${launcherUrl(a)}?2`, launcherUrl(a), "left 0"].toSorted(),
				stderr: "",
				status: 0,
			});
			const direct = spawnSync(requireTool("bun"), [join(a, "_pre.esm.js")], {
				encoding: "utf8",
				timeout: 10_000,
			});
			expect(direct.status).toBe(1);
			expect(direct.stderr).toContain(
				"_pre.esm.js runs only through its launcher: run or import pre.js instead",
			);
		} finally {
			for (const dir of [a, b]) {
				rmSync(dirname(dir), { recursive: true, force: true });
			}
		}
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
		// Both forms installed side by side, so the same node_modules serves both.
		const installed = `${tmpDir}-installed`;
		const plainDir = join(installed, "plain", "bin");
		const bytecodeDir = join(installed, "bytecode", "bin");
		rmSync(installed, { recursive: true, force: true });
		try {
			await buildProject(files, options);
			cpSync(bin, plainDir, { recursive: true });
			expect(await buildProject(files, { ...options, bytecode: true })).toContain("bytecode on");
			cpSync(bin, bytecodeDir, { recursive: true });
			// The installed package changes after staging, then goes.
			installPackage(
				join(installed, "node_modules"),
				"side",
				"globalThis.initialized = true;\nexport const id = 6;\n",
			);
			for (const runtime of runtimeBuns()) {
				expect(run(plainDir, [], runtime).stdout).toBe(
					'{"required":6,"loaded":true,"initialized":true}\n',
				);
				expect(run(bytecodeDir, [], runtime)).toEqual(run(plainDir, [], runtime));
			}
			rmSync(join(installed, "node_modules", "side"), { recursive: true });
			for (const runtime of runtimeBuns()) {
				expect(run(plainDir, [], runtime).stdout).toBe(
					'{"required":false,"loaded":false,"initialized":false}\n',
				);
				expect(run(bytecodeDir, [], runtime)).toEqual(run(plainDir, [], runtime));
			}
		} finally {
			rmSync(installed, { recursive: true, force: true });
		}
	}, 60_000);

	it.for([
		{
			name: "a static import",
			source: 'import { Database } from "bun:sqlite";\nconsole.log(typeof Database);\n',
			reason: "it imports bun:sqlite statically",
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
	])(
		"ships the plain bundle for $name, with the reason",
		{ timeout: 60_000 },
		async ({ source, reason }) => {
			const lines = await buildProject({ "cli.ts": source }, { bytecode: true, validate: false });
			expect(lines).toEqual([expect.stringContaining(`bytecode off: ${reason}`)]);
			expect(readdirSync(bin).filter((name) => name.startsWith("_pre."))).toEqual([]);
			expect(readFileSync(join(bin, "pre.js"), "utf8")).toMatch(
				/^#!\/usr\/bin\/env bun\n\/\/ @bun\n/,
			);
			expect(run(bin, []).status).toBe(0);
		},
	);
});
