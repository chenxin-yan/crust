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
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import { build } from "./build.ts";

const bun = which("bun");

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

describe.skipIf(bun === null || process.platform === "win32")("bytecode for a Bun package", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-bytecode-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const shipped = ["_pre.bytecode.js", "_pre.bytecode.js.jsc", "_pre.esm.js"];

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	/** Builds the project with `files` in `src/`; returns the build's Bytecode and Lazy lines. */
	const buildProject = async (
		files: Record<string, string>,
		options: {
			bytecode?: boolean;
			validate?: boolean;
			crust?: Record<string, unknown> | undefined;
			dependencies?: Record<string, string> | undefined;
		} = {},
	) => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		mkdirSync(join(tmpDir, "node_modules", "@crustjs"), { recursive: true });
		for (const name of ["@crustjs/core", "@crustjs/extensions"]) {
			symlinkSync(packageDir(name), join(tmpDir, "node_modules", name), "dir");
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
		return logged.flatMap((line) => (/Bytecode:|Lazy commands:/.test(line) ? [line.trim()] : []));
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
			"Lazy commands: 1 module(s) loaded on use: src/greet.ts",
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
				"Lazy commands: 1 module(s) loaded on use: src/greet.ts",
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
			name: "an import.meta.main in the entry",
			source: 'if (import.meta.main) console.log("main");\n',
			reason: "it does not compile as a script (",
		},
		{
			name: "a top-level arguments",
			source: "console.log(typeof arguments);\n",
			reason: "it does not compile as a script (",
		},
		{
			name: "crust.external",
			source: 'console.log("external");\n',
			crust: { external: ["left-out"] },
			dependencies: { "left-out": "1.0.0" },
			reason: "crust.external splits the bundle into chunk files",
		},
		{
			name: "a split bundle",
			source: 'console.log((await import("./big.ts")).big.length);\n',
			files: { "big.ts": `export const big = ${JSON.stringify("x".repeat(70 * 1024))};\n` },
			reason: "crust.lazy splits the bundle into 1 chunk file(s)",
		},
	])(
		"ships the plain bundle for $name, with the reason",
		{ timeout: 60_000 },
		async ({ source, files, crust, dependencies, reason }) => {
			const lines = await buildProject(
				{ "cli.ts": source, ...files },
				{ bytecode: true, validate: false, crust, dependencies },
			);
			expect(lines).toEqual([expect.stringContaining(`Bytecode: off for pre: ${reason}`)]);
			expect(readdirSync(bin).filter((name) => name.startsWith("_pre."))).toEqual([]);
			expect(readFileSync(join(bin, "pre.js"), "utf8")).toMatch(
				/^#!\/usr\/bin\/env bun\n\/\/ @bun\n/,
			);
			expect(run(bin, []).status).toBe(0);
		},
	);
});
