import { spawn, spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vite-plus/test";

import {
	installCodeCacheLauncher,
	readImportMetaFromLauncher,
	toScriptBody,
} from "../../src/code-cache.ts";
import { defined } from "../support/helpers.ts";

it("keeps Bun import positions in the original bundle across import.meta rewrites", () => {
	const code = [
		"const before = import.meta.url;",
		'import { sep as __crustImportMeta } from "node:path";',
		'console.log("import.meta", import.meta.main);',
		'import * as fs from "node:fs";',
	].join("\n");
	const read = readImportMetaFromLauncher(code);
	if ("reason" in read) {
		throw new Error(read.reason);
	}
	expect(read.name).toBe("__crustImportMeta1");
	expect(read.imports.map(({ start, end }) => code.slice(start, end))).toEqual([
		'import { sep as __crustImportMeta } from "node:path";',
		'import * as fs from "node:fs";',
	]);
	expect(read.code).toContain('console.log("import.meta", __crustImportMeta1.main);');
	expect(read.code).not.toContain("node:");
});

describe("toScriptBody", () => {
	it.each([
		`eval("typeof arguments")`,
		`function read() { return () => (eval)("arguments"); }`,
		String.raw`\u0065val("1")`,
	])(
		"keeps a plain bundle for a direct eval, which would see the launcher's scope: %s",
		(source) => {
			expect(toScriptBody(source)).toEqual({ reason: "it calls eval directly" });
			expect(readImportMetaFromLauncher(source)).toEqual({ reason: "it calls eval directly" });
		},
	);

	it.each([
		`(0, eval)('import("node:os")')`,
		`new Function("specifier", "return import(specifier)")("node:os")`,
		`globalThis.Function("s", "return import(s)")("node:os")`,
		"globalThis['Function'](`return import(${name})`)()",
		`Function.call(null, 'return import("node:os")')()`,
		`(globalThis?.Function)('return import("node:os")')()`,
		String.raw`new Function("return\timport('node:os')")()`,
	])("keeps a plain bundle for an import() it passes to eval or Function: %s", (source) => {
		expect(toScriptBody(source)).toEqual({ reason: "it passes an import to eval or Function" });
	});

	it.each([
		`new Function("a", "return a")(1); await import("node:os");`,
		`const F = Function; F("")();`,
		`new Function("return 'important'")()`,
		`(0, eval)("typeof arguments"); eval?.("1"); globalThis.eval("2");`,
		`const token = { Function: 26, eval: 27 }; console.log(token.Function, "import(x)");`,
	])("keeps the cache for other uses of eval and Function: %s", (source) => {
		expect(toScriptBody(source)).toHaveProperty("body");
	});

	it("reserves escaped helper names even when no imports need rewriting", () => {
		expect(toScriptBody(String.raw`const __crustImport\u004deta = 1;`)).toMatchObject({
			body: expect.stringContaining("function(__crustImportMeta1)"),
		});
	});

	it("reserves member receivers and rewrites imports in computed keys", () => {
		expect(toScriptBody("__crustImport[await import('node:os')];")).toMatchObject({
			body: expect.stringContaining("__crustImport[await __crustImport1('node:os')]"),
		});
	});

	it("wraps a bundle that compiles as a script and names why any other cannot be one", () => {
		expect(toScriptBody("await 0;\nconsole.log(1);")).toEqual({
			hasDynamicImport: false,
			body: '"use strict";(async function(__crustImportMeta){\nawait 0;\nconsole.log(1);\n})',
		});
		expect(toScriptBody('const m = await import("./x.js");')).toEqual({
			hasDynamicImport: true,
			body: '"use strict";(async function(__crustImportMeta,__crustImport){\nconst m = await __crustImport("./x.js");\n})',
		});
		// Strings and comments mentioning `import(` are not dynamic imports and add no second parameter.
		expect(
			toScriptBody('const s = "import(./x.js)"; // import("./y.js")\nconsole.log(s);'),
		).toEqual({
			hasDynamicImport: false,
			body: '"use strict";(async function(__crustImportMeta){\nconst s = "import(./x.js)"; // import("./y.js")\nconsole.log(s);\n})',
		});
		// Nested import.meta and import() with options and collision-free helper names.
		expect(
			toScriptBody(
				'const __crustImport = 1; const a = await import(import.meta.url, { with: { type: "json" } });',
			),
		).toEqual({
			hasDynamicImport: true,
			body: '"use strict";(async function(__crustImportMeta,__crustImport1){\nconst __crustImport = 1; const a = await __crustImport1(__crustImportMeta.url, { with: { type: "json" } });\n})',
		});
		expect(toScriptBody('import{readFileSync as r}from"node:fs";r(".");')).toEqual({
			reason: "it imports node:fs statically",
		});
		expect(toScriptBody('import e from"fake-native";e();')).toEqual({
			reason: "it imports fake-native statically",
		});
		expect(toScriptBody("var a=1;export{a};")).toEqual({ reason: "its entry has exports" });
		// Bun's require helper reads node:module through process.getBuiltinModule instead.
		expect(
			toScriptBody('import{createRequire as e}from"node:module";var r=e(import.meta.url);'),
		).toEqual({
			hasDynamicImport: false,
			body: '"use strict";(async function(__crustImportMeta){\nconst{createRequire:e}=process.getBuiltinModule("node:module");var r=e(__crustImportMeta.url);\n})',
		});
		// The reason is the rewritten bundle's, which no longer imports node:module first.
		expect(
			toScriptBody('import{createRequire as e}from"node:module";var r=e(".");export{r};'),
		).toEqual({ reason: "its entry has exports" });
		expect(toScriptBody('var r=1;import{createRequire as e}from"node:module";')).toEqual({
			reason: "it imports node:module statically",
		});
		// Every import.meta is the launcher's, on the syntax tree: not one in a string or a comment.
		expect(
			toScriptBody(
				'const m=import.meta;f(import.meta?.env,{...import.meta?.env},typeof import.meta,import.meta["main"],m.url,"import.meta",`import.meta ${import.meta.dirname}`);//import.meta\n',
			),
		).toEqual({
			hasDynamicImport: false,
			body: '"use strict";(async function(__crustImportMeta){\nconst m=__crustImportMeta;f(__crustImportMeta?.env,{...__crustImportMeta?.env},typeof __crustImportMeta,__crustImportMeta["main"],m.url,"import.meta",`import.meta ${__crustImportMeta.dirname}`);//import.meta\n\n})',
		});
		// A name the bundle contains, here a parameter that would hide the launcher's, is not used.
		expect(
			toScriptBody(
				"function read(__crustImportMeta){const m=import.meta;return m.url}console.log(read(1),__crustImportMeta1);",
			),
		).toEqual({
			hasDynamicImport: false,
			body: '"use strict";(async function(__crustImportMeta2){\nfunction read(__crustImportMeta){const m=__crustImportMeta2;return m.url}console.log(read(1),__crustImportMeta1);\n})',
		});
		expect(toScriptBody("console.log(import.meta.url;")).toMatchObject({
			reason: expect.stringMatching(/^acorn cannot parse it \(.+\)$/),
		});
		// In a module `typeof arguments` is "undefined"; in the function it would be "object".
		expect(toScriptBody("console.log(typeof arguments);")).toMatchObject({
			reason: expect.stringMatching(/^it does not compile as a script \(.*arguments.*\)$/),
		});
		expect(toScriptBody("function f(){return arguments.length}console.log(f(1));")).toHaveProperty(
			"body",
		);
	});
});

const cacheEntries = (dir: string) => readdirSync(dir).filter((name) => !name.endsWith(".prune"));

describe.skipIf(process.platform === "win32")("installCodeCacheLauncher", () => {
	const root = mkdtempSync(join(tmpdir(), "crust-code-cache-"));
	afterAll(() => rmSync(root, { recursive: true, force: true }));
	let count = 0;

	/** A package whose bin runs `bundle` through the launcher, with its own cache directory. */
	const install = async (bundle: string) => {
		const dir = join(root, String(count++));
		mkdirSync(join(dir, "pkg", "bin"), { recursive: true });
		writeFileSync(join(dir, "pkg", "package.json"), '{ "type": "module" }\n');
		const bin = join(dir, "pkg", "bin", "cli.js");
		writeFileSync(bin, `#!/usr/bin/env node\n${bundle}`);
		// What the build does with the launcher source, less the bundling.
		const copyLauncher = (entry: string) =>
			writeFile(bin, `#!/usr/bin/env node\n${readFileSync(entry, "utf8")}`);
		expect(await installCodeCacheLauncher(bin, copyLauncher)).toBeUndefined();
		const cacheDir = join(dir, "cache", "crust-code-cache");
		const run = (
			args: Array<string> = ["a"],
			env: NodeJS.ProcessEnv = {},
			execArgv: Array<string> = [],
		): SpawnSyncReturns<string> =>
			spawnSync(process.execPath, [...execArgv, bin, ...args], {
				env: {
					PATH: process.env.PATH,
					HOME: join(dir, "home"),
					XDG_CACHE_HOME: join(dir, "cache"),
					...env,
				},
				cwd: dir,
				encoding: "utf8",
				timeout: 10_000,
			});
		const cacheFile = () => {
			const names = (existsSync(cacheDir) ? cacheEntries(cacheDir) : []).filter(
				(name) => !name.endsWith(".tmp"),
			);
			expect(names.length).toBeLessThanOrEqual(1);
			return names[0] === undefined ? undefined : join(cacheDir, names[0]);
		};
		/** The cache file the run before wrote. */
		const cachePath = () => defined(cacheFile(), `a cache file in ${cacheDir}`);
		/** The header and whether the file holds two identical, non-empty copies of a payload. */
		const inspect = () => {
			const data = readFileSync(cachePath());
			const end = data.indexOf(10) + 1;
			const half = (data.length - end) / 2;
			return {
				header: data.toString("latin1", 0, end),
				twin: half > 0 && data.subarray(end, end + half).equals(data.subarray(end + half)),
				end,
				size: data.length,
			};
		};
		return { dir, bin, cacheDir, run, cacheFile, cachePath, inspect };
	};

	const BUNDLE =
		"const f = () => process.argv[2];\nawait 0;\nconsole.log(f(), this, import.meta.filename === process.argv[1], import.meta.url.endsWith('/cli.js'));\nprocess.exitCode = 3;\n";
	const OUTPUT = { status: 3, stdout: "a undefined true true\n", stderr: "" };

	it("leaves a header on the first run, writes the cache on the second and reads it after", async () => {
		const { bin, cacheDir, run, cacheFile, cachePath, inspect } = await install(BUNDLE);
		expect(readFileSync(join(bin, "..", "_cli.js"), "utf8")).toContain("await 0;");

		expect(run()).toMatchObject(OUTPUT);
		expect(statSync(cacheDir).mode & 0o777).toBe(0o700);
		expect(cacheFile()).toMatch(/[/\\]cli-[0-9a-f]+$/);
		expect(statSync(cachePath()).mode & 0o777).toBe(0o600);
		const header = inspect();
		expect(header.header).toMatch(
			new RegExp(
				`^crust-code-cache [0-9a-f]{16} ${process.version} ${process.arch} \\d+ \\d+ [\\d.]+\\n$`,
			),
		);
		expect(header.size).toBe(header.end);

		expect(run()).toMatchObject(OUTPUT);
		const written = inspect();
		expect(written).toMatchObject({ header: header.header, twin: true });
		const { mtimeMs } = statSync(cachePath());
		expect(run()).toMatchObject(OUTPUT);
		expect(statSync(cachePath()).mtimeMs).toBe(mtimeMs);
		expect(cacheEntries(cacheDir)).toHaveLength(1);

		// Stack traces name the bundle by path, at its line in the bin it replaced.
		const thrown = (await install("\nthrow new Error('boom');\n")).run();
		expect(thrown.status).toBe(1);
		expect(thrown.stderr).toMatch(/_cli\.js:3\b/);
	});

	it("runs without the cache and rewrites it when either copy or the file is damaged", async () => {
		const { cachePath, inspect, run } = await install(BUNDLE);
		run();
		run();
		const { end, size } = inspect();
		const half = (size - end) / 2;
		const offsets = [0, 40, Math.floor(half / 2), half - 1].flatMap((offset) => [
			end + offset,
			end + half + offset,
		]);
		for (const offset of offsets) {
			const data = readFileSync(cachePath());
			data.writeUInt8(data.readUInt8(offset) ^ 0xff, offset);
			writeFileSync(cachePath(), data);
			expect(run()).toMatchObject(OUTPUT);
			expect(inspect()).toMatchObject({ twin: true, size });
		}
		for (const length of [size - 1, size - half, end + 1]) {
			writeFileSync(cachePath(), readFileSync(cachePath()).subarray(0, length));
			expect(run()).toMatchObject(OUTPUT);
			expect(inspect()).toMatchObject({ twin: true, size });
		}
		// A damaged header reads as another build's: the next run leaves a fresh header.
		const data = readFileSync(cachePath());
		data.writeUInt8(data.readUInt8(3) ^ 0xff, 3);
		writeFileSync(cachePath(), data);
		expect(run()).toMatchObject(OUTPUT);
		expect(inspect().size).toBe(end);
	});

	it("discards a cache from another build, Node version or architecture, or with other V8 flags", async () => {
		const { bin, cachePath, inspect, run } = await install(BUNDLE);
		run();
		run();
		const warm = inspect();
		for (const [field, value] of [
			[2, "v1.0.0"],
			[3, "other"],
			[1, "0000000000000000"],
		] as const) {
			const parts = warm.header.split(" ");
			parts[field] = value;
			const data = readFileSync(cachePath());
			writeFileSync(
				cachePath(),
				Buffer.concat([Buffer.from(parts.join(" "), "latin1"), data.subarray(warm.end)]),
			);
			expect(run()).toMatchObject(OUTPUT);
			expect(inspect()).toEqual({ ...warm, twin: false, size: warm.end });
			run();
		}
		// V8 rejects a cache made with other flags; the run rewrites it.
		const before = readFileSync(cachePath());
		expect(run(["a"], {}, ["--no-opt"])).toMatchObject(OUTPUT);
		expect(readFileSync(cachePath()).equals(before)).toBe(false);
		expect(inspect().twin).toBe(true);

		// The bundle changed in place, even at the same length.
		const bundle = join(bin, "..", "_cli.js");
		writeFileSync(bundle, readFileSync(bundle, "utf8").replace("exitCode = 3", "exitCode = 4"));
		expect(run()).toMatchObject({ ...OUTPUT, status: 4 });
		expect(inspect().size).toBeLessThan(warm.size);
	});

	it("skips cache creation when NODE_DISABLE_COMPILE_CACHE is set, even if empty", async () => {
		const { cacheDir, run } = await install("console.log(process.argv.slice(2).join(' '));\n");
		expect(run(["a"], { NODE_DISABLE_COMPILE_CACHE: "" })).toMatchObject({ stdout: "a\n" });
		expect(run(["a"], { NODE_DISABLE_COMPILE_CACHE: "1" })).toMatchObject({ stdout: "a\n" });
		expect(existsSync(cacheDir)).toBe(false);
		expect(run(["--help"])).toMatchObject({ stdout: "--help\n" });
		expect(existsSync(cacheDir)).toBe(true);
	});

	it.skipIf(process.getuid?.() === 0)(
		"runs without a cache in a directory that is not its own private one or cannot be written",
		async () => {
			const { dir, cacheDir, cacheFile, run } = await install(BUNDLE);
			const noCache = (env: NodeJS.ProcessEnv = {}, execArgv: Array<string> = []) => {
				expect(run(["a"], env, execArgv)).toMatchObject(OUTPUT);
				expect(cacheFile()).toBeUndefined();
			};
			mkdirSync(cacheDir, { recursive: true });
			for (const mode of [0o770, 0o707, 0o500]) {
				chmodSync(cacheDir, mode);
				noCache();
			}
			chmodSync(cacheDir, 0o700);
			// Another owner, which only root can arrange, as the launcher sees it.
			const otherUser = join(dir, "other-user.mjs");
			writeFileSync(otherUser, "process.getuid = () => process.geteuid() + 1;\n");
			noCache({}, ["--import", otherUser]);
			rmSync(cacheDir, { recursive: true });
			const elsewhere = join(dir, "elsewhere");
			mkdirSync(elsewhere, { mode: 0o700 });
			symlinkSync(elsewhere, cacheDir);
			noCache();
			expect(readdirSync(elsewhere)).toEqual([]);
			rmSync(cacheDir);
			// A read-only cache home: the directory cannot be created.
			chmodSync(join(dir, "cache"), 0o500);
			noCache();
			chmodSync(join(dir, "cache"), 0o700);
			// A relative XDG_CACHE_HOME is ignored for ~/.cache.
			expect(run(["a"], { XDG_CACHE_HOME: "cache" })).toMatchObject(OUTPUT);
			expect(readdirSync(join(dir, "home", ".cache", "crust-code-cache"))).toHaveLength(1);
			noCache({ XDG_CACHE_HOME: "cache", HOME: "home" });
		},
	);

	it("prunes files older than 30 days only on the first payload write of the day", async () => {
		const { cacheDir, run } = await install(`Date.now = () => Number(process.env.NOW);\n${BUNDLE}`);
		// Both writes are on the same local date, two seconds apart across UTC midnight.
		const midnight = Date.UTC(2026, 0, 2);
		const today = { TZ: "America/New_York", NOW: String(midnight - 1000) };
		const later = { ...today, NOW: String(midnight + 1000) };
		const backdate = (name: string, age: number, directory = false) => {
			const path = join(cacheDir, name);
			if (directory) {
				mkdirSync(path);
			} else {
				writeFileSync(path, "x");
			}
			const modified = new Date(midnight - age * 86_400_000);
			utimesSync(path, modified, modified);
		};
		mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
		backdate("gone-0000aaaa", 31);
		backdate("gone-0000aaaa.123-abc.tmp", 31);
		backdate("recent-0000bbbb", 30);
		// A Bun package's entry, and what is no launcher's.
		backdate("gone-0000aaaa.bun", 31, true);
		backdate("old-directory", 31, true);
		backdate("notes.txt", 31);
		const names = () => cacheEntries(cacheDir).toSorted();

		// The run that leaves the header removes nothing.
		expect(run(["a"], today)).toMatchObject(OUTPUT);
		expect(readdirSync(cacheDir)).toHaveLength(7);
		const own = defined(
			names().find((name) => name.startsWith("cli-")),
			"this bundle's cache file",
		);
		const file = join(cacheDir, own);
		const header = readFileSync(file);
		const writePayload = (env: NodeJS.ProcessEnv) => {
			expect(run(["a"], env)).toMatchObject(OUTPUT);
			expect(statSync(file).size).toBeGreaterThan(header.length);
		};
		writePayload(today);
		expect(names()).toEqual([own, "notes.txt", "old-directory", "recent-0000bbbb"].toSorted());

		backdate("gone-0000aaaa", 31);
		writeFileSync(file, header);
		writePayload(today);
		expect(names()).toContain("gone-0000aaaa");
		// Even when a sweep is due, a warm read leaves it to the next writer.
		expect(run(["a"], later)).toMatchObject(OUTPUT);
		expect(names()).toContain("gone-0000aaaa");
		writeFileSync(file, header);
		writePayload(later);
		expect(names()).toEqual([own, "notes.txt", "old-directory"].toSorted());
		expect(readdirSync(cacheDir)).toHaveLength(4); // Only the latest sweep stamp remains.
	});

	it("keeps a whole cache when runs start together or a writer dies before its rename", async () => {
		const { bin, cacheDir, cachePath, inspect, run } = await install(BUNDLE);
		run();
		const header = inspect();
		const runs = await Promise.all(
			Array.from(
				{ length: 6 },
				() =>
					new Promise<number | null>((resolve) => {
						const child = spawn(process.execPath, [bin, "a"], {
							env: { PATH: process.env.PATH, XDG_CACHE_HOME: join(cacheDir, "..") },
							stdio: "ignore",
						});
						child.on("exit", resolve);
					}),
			),
		);
		expect(runs).toEqual([3, 3, 3, 3, 3, 3]);
		expect(inspect()).toMatchObject({ header: header.header, twin: true });
		expect(cacheEntries(cacheDir)).toHaveLength(1);

		// Killed after writing its temporary file: the named file is untouched.
		const before = readFileSync(cachePath());
		writeFileSync(cachePath(), before.subarray(0, header.end));
		const dies = join(cacheDir, "..", "dies.mjs");
		writeFileSync(
			dies,
			'import fs from "node:fs";\nfs.fsyncSync = () => process.kill(process.pid, "SIGKILL");\n',
		);
		expect(run(["a"], {}, ["--import", dies]).signal).toBe("SIGKILL");
		expect(readFileSync(cachePath()).length).toBe(header.end);
		expect(readdirSync(cacheDir).filter((name) => name.endsWith(".tmp"))).toHaveLength(1);
		expect(run()).toMatchObject(OUTPUT);
		expect(inspect().twin).toBe(true);
	});

	it("runs generated code, warning only when it imports in a way the build cannot see", async () => {
		const { bin, inspect, run } = await install(
			`const sum = new Function("a", "b", "return a + b")(1, (0, eval)("2"));
const F = Function;
const loaded = process.argv[2] === "import" ? (await F("s", "return import(s)")("./later.mjs")).value : "none";
console.log(sum, loaded);`,
		);
		writeFileSync(join(bin, "..", "later.mjs"), 'export const value = "loaded";');
		for (let i = 0; i < 3; i++) {
			expect(run()).toMatchObject({ status: 0, stdout: "3 none\n", stderr: "" });
		}
		expect(inspect().twin).toBe(true);
		expect(run(["import"])).toMatchObject({
			status: 0,
			stdout: "3 loaded\n",
			stderr: expect.stringContaining("vm.USE_MAIN_CONTEXT_DEFAULT_LOADER"),
		});
	});

	it("caches bundles that call dynamic import() and resolves specifiers relative to the launcher", async () => {
		const { bin, inspect, run } = await install(
			"const __crust\\u0049mport = 1; const __crustImport\\u004deta = 2;\n" +
				'const sibling = await import /* chunk */ ("./sibling.mjs");\n' +
				'if (!import /* origin */ .meta.url.endsWith("/cli.js")) throw new Error("wrong URL");\n' +
				'const data = await import("./data.json", { with: { type: "json" } });\n' +
				'const os = await import(["node", "os"].join(":"));\n' +
				"console.log(sibling.value, data.default.ok, typeof os.EOL);\n",
		);
		writeFileSync(join(bin, "..", "sibling.mjs"), 'export const value = "loaded";\n');
		writeFileSync(join(bin, "..", "data.json"), '{ "ok": 42 }\n');

		expect(run()).toMatchObject({ status: 0, stdout: "loaded 42 string\n", stderr: "" });
		const header = inspect();
		expect(header.size).toBe(header.end);

		expect(run()).toMatchObject({ status: 0, stdout: "loaded 42 string\n", stderr: "" });
		expect(inspect()).toMatchObject({ header: header.header, twin: true });

		expect(run()).toMatchObject({ status: 0, stdout: "loaded 42 string\n", stderr: "" });
	});
});
