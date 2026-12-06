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
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import { build } from "./build.ts";
import { readEntryMainFromLauncher } from "./bun-bytecode.ts";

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
	for (const path of [bun!, ...installed]) {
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

describe("readEntryMainFromLauncher", () => {
	const entry = resolve("/p", "src", "cli.ts");
	const map = (source: string, mappings: string) =>
		Buffer.from(JSON.stringify({ version: 3, sources: [source], names: [], mappings })).toString(
			"base64",
		);
	const code = "if(import.meta.main)f();\n";

	it("reads an import.meta.main from the launcher only where the source map places it in the entry", () => {
		expect(
			readEntryMainFromLauncher(code, map("src/cli.ts", "AAAA,GAAG"), entry, resolve("/p")),
		).toEqual({
			code: "if(__crustImportMeta.main)f();\n",
		});
		// From a module Bun did not fold, or where the map names no position, it is refused.
		const refused = {
			reason: "its source map does not place the import.meta.main at 1:4 in its entry",
		};
		expect(
			readEntryMainFromLauncher(code, map("src/dep.ts", "AAAA,GAAG"), entry, resolve("/p")),
		).toEqual(refused);
		expect(
			readEntryMainFromLauncher(code, map("src/cli.ts", "AAAA"), entry, resolve("/p")),
		).toEqual(refused);
		// Any other import.meta is left for the body check to refuse.
		expect(
			readEntryMainFromLauncher(
				"f(import.meta.file);\n",
				map("src/cli.ts", "AAAA"),
				entry,
				resolve("/p"),
			),
		).toEqual({ code: "f(import.meta.file);\n" });
	});
});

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
const facts = defineCommand("facts", { description: "Facts" }, (c) => c.action(({ stdout }) => stdout(JSON.stringify({ strict, virtual, helperMain, url: import.meta.url.endsWith("/bin/pre.js"), dir: import.meta.dir.endsWith("/bin"), marker: process.env.CRUST_INTERNAL_BUILD ?? null }))));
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

describe.skipIf(bun === null || process.platform === "win32")("bytecode for a Bun package", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-bytecode-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const shipped = ["_pre.bytecode.js", "_pre.bytecode.js.jsc", "_pre.esm.js"];

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	/** Builds the project with `files` in `src/`; returns the build's Bytecode, Lazy and Kept eager lines. */
	const buildProject = async (
		files: Record<string, string>,
		options: {
			bytecode?: boolean;
			validate?: boolean;
			crust?: Record<string, unknown> | undefined;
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
			onLog: (line) => logged.push(line),
		});
		return logged.flatMap((line) =>
			/Bytecode:|Lazy commands:|Kept eager:/.test(line) ? [line.trim()] : [],
		);
	};
	const run = (dir: string, args: ReadonlyArray<string>, command = bun!) => {
		const { stdout, stderr, status } = spawnSync(command, [join(dir, "pre.js"), ...args], {
			encoding: "utf8",
			env: { PATH: process.env.PATH },
			stdio: ["ignore", "pipe", "pipe"],
			timeout: 10_000,
		});
		return { stdout, stderr, status };
	};
	const runAll = (dir: string) => ARGVS.map((argv) => run(dir, argv));

	it("ships bytecode only on request and prints what the plain bundle prints, on any Bun", async () => {
		const files = { "cli.ts": APP, "greet.ts": GREET, "helper.ts": HELPER };
		expect(await buildProject(files)).toEqual([
			"Kept eager: all command modules: crust.bunPlugins is set, and the build reads command names and metadata without them",
		]);
		// Also a bin/ directory, so the bundle's import.meta reads the same.
		const plainDir = join(`${tmpDir}-plain`, "bin");
		rmSync(dirname(plainDir), { recursive: true, force: true });
		cpSync(bin, plainDir, { recursive: true });
		try {
			expect(readdirSync(plainDir).toSorted()).toEqual(["pre.js", "pre.precomputed.json"]);
			const plain = runAll(plainDir);
			expect(plain[6]!.stdout).toBe(
				'{"strict":true,"virtual":42,"helperMain":false,"url":true,"dir":true,"marker":"1"}\n',
			);
			expect(plain[7]!.stderr).toContain("failed on purpose");

			expect(await buildProject(files, { bytecode: true })).toEqual([
				"Kept eager: all command modules: crust.bunPlugins is set, and the build reads command names and metadata without them",
				"Bytecode: on for pre",
			]);
			expect(readdirSync(bin).toSorted()).toEqual([...shipped, "pre.js", "pre.precomputed.json"]);
			expect(readFileSync(join(bin, "_pre.bytecode.js"), "utf8")).toMatch(
				/^\/\/ @bun @bytecode @bun-cjs\n/,
			);
			expect(runAll(bin)).toEqual(plain);
			expect(run(bin, ["where"]).stdout).toBe("_pre.bytecode.js\n");

			// The precomputed-output check runs before the launcher loads either form.
			const launcher = readFileSync(join(bin, "pre.js"), "utf8");
			const forms = shipped.map((name) => [name, readFileSync(join(bin, name))] as const);
			for (const [name] of forms) {
				rmSync(join(bin, name));
			}
			expect(run(bin, ["--help"])).toEqual(plain[1]);
			for (const [name, code] of forms) {
				writeFileSync(join(bin, name), code);
			}

			// A damaged or missing .jsc file: Bun parses the bytecode build's source instead.
			const jsc = join(bin, "_pre.bytecode.js.jsc");
			writeFileSync(jsc, forms[1]![1].subarray(0, 1000));
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, Buffer.alloc(forms[1]![1].length, 0xa5));
			expect(runAll(bin)).toEqual(plain);
			rmSync(jsc);
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(jsc, forms[1]![1]);

			// A bytecode build that does not load runs the ESM form.
			rmSync(join(bin, "_pre.bytecode.js"));
			expect(run(bin, ["where"]).stdout).toBe("_pre.esm.js\n");
			expect(runAll(bin)).toEqual(plain);
			writeFileSync(join(bin, "_pre.bytecode.js"), forms[0]![1]);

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
			"Lazy commands: 1 module(s) loaded on use: src/greet.ts",
			"Bytecode: on for pre",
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
				"Bytecode: on for pre",
			]);
		} finally {
			vi.unstubAllEnvs();
			rmSync(shimDir, { recursive: true, force: true });
		}
		expect(run(bin, []).stdout).toBe("_pre.bytecode.js\n");
	}, 60_000);

	it("gives the entry the launcher's import.meta.main and a dependency false, on every Bun", async () => {
		const files = {
			"cli.ts":
				'import { depMain } from "./dep.ts";\nif (import.meta.main) console.log("entry ran as main");\nconsole.log(JSON.stringify({ entry: import.meta.main, dep: depMain }));\nconsole.error(/_pre\\.\\w+\\.js/.exec(new Error().stack ?? "")?.[0] ?? "pre.js");\n',
			"dep.ts":
				'export const depMain = import.meta.main;\nif (import.meta.main) console.log("dep ran as main");\n',
		};
		const stdout = 'entry ran as main\n{"entry":true,"dep":false}\n';
		expect(await buildProject(files, { validate: false })).toEqual([]);
		const plainDir = join(`${tmpDir}-plain`, "bin");
		rmSync(dirname(plainDir), { recursive: true, force: true });
		cpSync(bin, plainDir, { recursive: true });
		try {
			expect(await buildProject(files, { bytecode: true, validate: false })).toEqual([
				"Bytecode: on for pre",
			]);
			const buns = runtimeBuns();
			for (const runtime of buns) {
				expect(run(plainDir, [], runtime)).toEqual({ stdout, stderr: "pre.js\n", status: 0 });
				// The bytecode form on the Bun that compiled it, the ESM form on any other.
				const form = runtime === bun ? "_pre.bytecode.js" : "_pre.esm.js";
				expect(run(bin, [], runtime)).toEqual({ stdout, stderr: `${form}\n`, status: 0 });
			}
			const launcher = readFileSync(join(bin, "pre.js"), "utf8");
			const identity = /"\d+\.\d+\.\d+[^"+]*\+[0-9a-f]+"/;
			expect(launcher).toMatch(identity);
			writeFileSync(join(bin, "pre.js"), launcher.replace(identity, '"0.0.0+0"'));
			expect(run(bin, [])).toEqual({ stdout, stderr: "_pre.esm.js\n", status: 0 });
		} finally {
			rmSync(dirname(plainDir), { recursive: true, force: true });
		}
	}, 120_000);

	it("gives each launcher a program imports at once its own import.meta in the ESM form", async () => {
		// The app waits when PRE_SLOW names its directory, so the other launchers run meanwhile.
		const files = {
			"cli.ts":
				"if (process.env.PRE_SLOW === import.meta.dir) await new Promise((resolve) => setTimeout(resolve, 200));\nconsole.log(import.meta.url);\n",
		};
		expect(await buildProject(files, { bytecode: true, validate: false })).toEqual([
			"Bytecode: on for pre",
		]);
		const launcher = readFileSync(join(bin, "pre.js"), "utf8");
		const identity = /"\d+\.\d+\.\d+[^"+]*\+[0-9a-f]+"/;
		expect(launcher).toMatch(identity);
		writeFileSync(join(bin, "pre.js"), launcher.replace(identity, '"0.0.0+0"'));
		// Two packages; the second's path has a space and a %, and is also reached through a bin link.
		const [a, b] = [`${tmpDir}-a`, `${tmpDir}-b %25`].map((dir) => join(dir, "bin"));
		const link = join(`${tmpDir}-a`, "node_modules", ".bin", "pre");
		const importer = join(`${tmpDir}-a`, "importer.mjs");
		const url = (path: string) => pathToFileURL(join(path, "pre.js")).href;
		try {
			for (const dir of [a!, b!]) {
				rmSync(dirname(dir), { recursive: true, force: true });
				cpSync(bin, dir, { recursive: true });
			}
			mkdirSync(dirname(link), { recursive: true });
			symlinkSync(join(b!, "pre.js"), link);
			writeFileSync(
				importer,
				'await Promise.all(process.argv.slice(2).map((specifier) => import(specifier)));\nconsole.log(`left ${globalThis[Symbol.for("crust.importMeta")]?.size ?? 0}`);\n',
			);
			const imported = (specifiers: Array<string>, slow?: string) => {
				const { stdout, stderr, status } = spawnSync(bun!, [importer, ...specifiers], {
					encoding: "utf8",
					env: { PATH: process.env.PATH, ...(slow === undefined ? {} : { PRE_SLOW: slow }) },
					timeout: 10_000,
				});
				return { lines: stdout.trim().split("\n").toSorted(), stderr, status };
			};
			const both = { lines: [url(a!), url(b!), "left 0"].toSorted(), stderr: "", status: 0 };
			expect(imported([url(a!), url(b!)])).toEqual(both);
			expect(imported([url(a!), url(b!)], a)).toEqual(both);
			expect(imported([url(a!), pathToFileURL(link).href], b)).toEqual(both);
			// Static imports of both from one module, on every Bun.
			const staticImporter = join(`${tmpDir}-a`, "static.mjs");
			writeFileSync(
				staticImporter,
				`import ${JSON.stringify(url(a!))};\nimport ${JSON.stringify(url(b!))};\nconsole.log(\`left \${globalThis[Symbol.for("crust.importMeta")]?.size ?? 0}\`);\n`,
			);
			for (const runtime of runtimeBuns()) {
				for (const slow of [undefined, a!, b!]) {
					const { stdout, stderr, status } = spawnSync(runtime, [staticImporter], {
						encoding: "utf8",
						env: { PATH: process.env.PATH, ...(slow === undefined ? {} : { PRE_SLOW: slow }) },
						timeout: 10_000,
					});
					expect({ lines: stdout.trim().split("\n").toSorted(), stderr, status }).toEqual(both);
				}
			}
			// The same package four times: once per instance of its launcher, as the plain bundle runs.
			const specifiers = ["./bin/pre.js?1", "./bin/pre.js?2", "./bin/pre.js", url(a!)];
			expect(imported(specifiers)).toEqual({
				lines: [`${url(a!)}?1`, `${url(a!)}?2`, url(a!), "left 0"].toSorted(),
				stderr: "",
				status: 0,
			});
			const direct = spawnSync(bun!, [join(a!, "_pre.esm.js")], {
				encoding: "utf8",
				timeout: 10_000,
			});
			expect(direct.status).toBe(1);
			expect(direct.stderr).toContain(
				"_pre.esm.js runs only through its launcher: run or import pre.js instead",
			);
		} finally {
			for (const dir of [a!, b!]) {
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
		expect(lines).toEqual(["Bytecode: on for pre"]);
		expect(readdirSync(bin).toSorted()).toEqual([...shipped, "pre.js"]);
		expect(run(bin, [])).toEqual({ stdout: `${70 * 1024}\n`, stderr: "", status: 0 });
	}, 60_000);

	it("loads a crust.external package at run time as the plain bundle does, on any Bun", async () => {
		const files = {
			"cli.ts":
				'const loaded = await import("side").then(() => true, () => false);\nconsole.log(JSON.stringify({ loaded, initialized: globalThis.initialized ?? false }));\n',
		};
		const options = {
			validate: false,
			crust: { external: ["side"], bunPlugins: [] },
			dependencies: { side: "1.0.0" },
			packages: { side: "export const id = 5;\n" },
		};
		// Both forms installed side by side, so the same node_modules serves both.
		const installed = `${tmpDir}-installed`;
		const [plainDir, bytecodeDir] = ["plain", "bytecode"].map((form) =>
			join(installed, form, "bin"),
		);
		rmSync(installed, { recursive: true, force: true });
		try {
			await buildProject(files, options);
			cpSync(bin, plainDir!, { recursive: true });
			expect(await buildProject(files, { ...options, bytecode: true })).toContain(
				"Bytecode: on for pre",
			);
			cpSync(bin, bytecodeDir!, { recursive: true });
			// The installed package changes after staging, then goes.
			installPackage(
				join(installed, "node_modules"),
				"side",
				"globalThis.initialized = true;\nexport const id = 6;\n",
			);
			for (const runtime of runtimeBuns()) {
				expect(run(plainDir!, [], runtime).stdout).toBe('{"loaded":true,"initialized":true}\n');
				expect(run(bytecodeDir!, [], runtime)).toEqual(run(plainDir!, [], runtime));
			}
			rmSync(join(installed, "node_modules", "side"), { recursive: true });
			for (const runtime of runtimeBuns()) {
				expect(run(plainDir!, [], runtime).stdout).toBe('{"loaded":false,"initialized":false}\n');
				expect(run(bytecodeDir!, [], runtime)).toEqual(run(plainDir!, [], runtime));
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
			name: "an import.meta other than the launcher's",
			source: "console.log(import.meta.file);\n",
			reason: "it does not compile as a script (",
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
			expect(lines).toEqual([expect.stringContaining(`Bytecode: off for pre: ${reason}`)]);
			expect(readdirSync(bin).filter((name) => name.startsWith("_pre."))).toEqual([]);
			expect(readFileSync(join(bin, "pre.js"), "utf8")).toMatch(
				/^#!\/usr\/bin\/env bun\n\/\/ @bun\n/,
			);
			expect(run(bin, []).status).toBe(0);
		},
	);
});
