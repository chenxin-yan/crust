import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { build } from "../src/build.ts";
import { requireTool } from "./helpers.ts";

const packageDir = (name: string) => {
	let dir = dirname(fileURLToPath(import.meta.resolve(name)));
	while (!existsSync(join(dir, "package.json"))) {
		dir = dirname(dir);
	}
	return dir;
};
const bun = which("bun");
const node = which("node");

const treeLines = (logged: ReadonlyArray<string>) =>
	logged.flatMap((line) =>
		/^[│ ]*[┌├└─] /.test(line) ? [line.replaceAll(/(?<=\S) {2,}/g, "  ")] : [],
	);

const command = (name: string, output = name) =>
	`import { defineCommand } from "@crustjs/core";\nexport const ${name} = defineCommand("${name}", { description: "Run ${name}" }, (c) => c.flags({ "${output}-only": { type: "boolean" } }).action(({ stdout }) => stdout("${output}")));\n`;

/** A module that exports a `list` command, which prints `group`. */
const listModule = (group: string) =>
	`import { defineCommand } from "@crustjs/core";\nexport const list = defineCommand("list", { description: "List ${group}" }, (c) => c.action(({ stdout }) => stdout("${group}")));\n`;

/** A module that exports the command `name`, parent of the `list` in `<name>-list.ts`. */
const groupModule = (name: string, more = "") =>
	`import { defineCommand } from "@crustjs/core";\nimport { list } from "./${name}-list.ts";\nexport const ${name} = defineCommand("${name}", { description: "Manage ${name}" }, (c) => c.add(list)${more});\n`;

/** Runs a bundle without colour. */
const runBundle = (runtime: "bun" | "node", bundle: string, ...args: Array<string>) => {
	const result = spawnSync(requireTool(runtime), [bundle, ...args], {
		encoding: "utf8",
		timeout: 10_000,
		env: {
			...process.env,
			NODE_DISABLE_COMPILE_CACHE: undefined,
			XDG_CACHE_HOME: dirname(bundle),
			LOCALAPPDATA: dirname(bundle),
			NO_COLOR: "1",
		},
	});
	return { stdout: result.stdout, stderr: result.stderr, status: result.status };
};

describe.skipIf(bun === null || node === null)("command modules", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-command-modules-"));
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));
	const project = (name: string, files: Record<string, string>): string => {
		const dir = join(tmpDir, name);
		mkdirSync(join(dir, "node_modules", "@crustjs"), { recursive: true });
		symlinkSync(packageDir("@crustjs/core"), join(dir, "node_modules", "@crustjs", "core"), "dir");
		for (const [file, content] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, file)), { recursive: true });
			writeFileSync(join(dir, file), content);
		}
		return dir;
	};

	it("shows the snapshot's command files, including renamed definitions and nested commands", async () => {
		const dir = project("tree", {
			"package.json": JSON.stringify({
				name: "treeapp",
				version: "0.1.0",
				bin: { treeapp: "cli.ts" },
				crust: { runtime: "node", artifact: "package" },
			}),
			"db.ts": groupModule(
				"db",
				'.command("ping", {}, (p) => p.action(({ stdout }) => stdout("pong")))',
			),
			"db-list.ts": listModule("db"),
			"user.ts": groupModule("user"),
			"user-list.ts": listModule("user"),
			// In the project, though its name starts with two dots.
			"..dots.ts": command("dots"),
			"group.ts":
				'import { defineCommand } from "@crustjs/core";\nexport const group = defineCommand("group", { description: "Group" }, (c) => c.command("info", {}, (i) => i.action(({ stdout }) => stdout("info"))));\n',
			"hello.ts": command("hello"),
			"barrel.ts": 'export { hello } from "./hello.ts";\n',
			"node_modules/fake-ext/package.json":
				'{ "name": "fake-ext", "version": "1.0.0", "type": "module", "main": "index.js" }',
			"node_modules/fake-ext/index.js":
				'import { defineCommand, defineExtension } from "@crustjs/core";\nexport const fake = defineExtension("fake:ext").add(defineCommand("extra", {}, (c) => c.command("more", {}, (m) => m.action(() => {})))).add(defineCommand("__internal", { hidden: true }, (c) => c.action(() => {})));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { db } from "./db.ts";\nimport { user } from "./user.ts";\nimport { dots } from "./..dots.ts";\nimport { hello } from "./barrel.ts";\nimport { fake } from "fake-ext";\nimport { group } from "./group.ts";\nimport { defineExtension } from "@crustjs/core";\nawait new Crust("treeapp", { description: "Tree" }).add(db, user, dots, hello, hello.as("hi")).command("inline", {}, (c) => c.action(() => {})).extend(fake, defineExtension("local:ext").add(group)).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(treeLines(logged)).toEqual([
			"┌ db  db.ts",
			"│ ├ list  db-list.ts",
			"│ └ ping",
			"├ user  user.ts",
			"│ └ list  user-list.ts",
			"├ dots  ..dots.ts",
			"├ hello  hello.ts",
			"├ hi  hello.ts",
			"├ inline",
			"├ extra  fake:ext",
			"│ └ more",
			"└ group  group.ts",
			"  └ info",
		]);
	}, 60_000);

	// The entry runs in Bun, so it defines `hello` in on-bun.ts; the Node target bundles on-node.ts.
	it("shows the snapshot source without overriding the target’s conditional imports", async () => {
		const dir = project("conditional-command", {
			"package.json": JSON.stringify({
				name: "condapp",
				version: "0.1.0",
				bin: { condapp: "cli.ts" },
				imports: { "#hello": { bun: "./on-bun.ts", default: "./on-node.ts" } },
				crust: { runtime: "node", artifact: "package" },
			}),
			"on-bun.ts": command("hello", "bun"),
			"on-node.ts": command("hello", "node"),
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { completion } from "@crustjs/completion";\nimport { hello } from "#hello";\nawait new Crust("condapp", { description: "Cond" }).extend(completion({version:"1.0.0"})).add(hello).execute();\n',
		});
		symlinkSync(
			packageDir("@crustjs/completion"),
			join(dir, "node_modules", "@crustjs", "completion"),
			"dir",
		);
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(treeLines(logged)).toEqual([
			"┌ hello  on-bun.ts",
			"└ completion  crust:completion",
			"─ crust:completion  4 files",
		]);
		const result = runBundle(
			"node",
			join(dir, ".crust", "root", "bin", "condapp.js"),
			"completion",
			"bash",
		);
		expect(result.status).toBe(0);
		expect(result.stdout.includes("--bun-only")).toBe(false);
		expect(result.stdout.includes("--node-only")).toBe(true);
		expect(
			runBundle("node", join(dir, ".crust", "root", "bin", "condapp.js"), "hello"),
		).toMatchObject({
			status: 0,
			stdout: "node\n",
		});
		const cache = join(
			dir,
			".crust",
			"root",
			"bin",
			"crust-code-cache",
			...(process.platform === "win32" ? ["Cache"] : []),
		);
		expect(readdirSync(cache).filter((name) => name.startsWith("condapp-"))).toHaveLength(1);
	}, 60_000);

	it("applies constants to the bundled commands without rewriting the build driver", async () => {
		const dir = project("constants", {
			"package.json": JSON.stringify({
				name: "stableapp",
				version: "0.1.0",
				bin: { stableapp: "cli.ts" },
				crust: {
					runtime: "node",
					artifact: "package",
					define: { __RELEASE__: "stable", Bun: null },
				},
			}),
			"release.ts":
				'if (typeof __RELEASE__ === "undefined") process.exit(1);\nexport const release = __RELEASE__;\n',
			"hello.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { release } from "./release.ts";\nexport const hello = defineCommand("hello", { description: "Run hello" }, (c) => c.action(({ stdout }) => stdout(release)));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("stableapp", { description: "Stable" }).add(hello).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(treeLines(logged)).toEqual(["─ hello  hello.ts"]);
		expect(
			runBundle("node", join(dir, ".crust", "root", "bin", "stableapp.js"), "hello"),
		).toMatchObject({
			status: 0,
			stdout: "stable\n",
		});
	}, 60_000);

	it("respects project plugins that rewrite imports in command modules", async () => {
		const virtual =
			'  build.onResolve({ filter: /^\\.\\/virtual\\.ts$/ }, () => ({ path: "virtual.ts", namespace: "virtual" }));\n' +
			'  build.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({ contents: \'export const greeting = "hi";\', loader: "ts" }));\n';
		const dir = project("plugin", {
			"package.json": JSON.stringify({
				name: "pluginapp",
				version: "0.1.0",
				bin: { pluginapp: "cli.ts" },
				crust: {
					runtime: "node",
					artifact: "package",
					bunPlugins: ["./plugin.ts"],
				},
			}),
			// The Command Snapshot imports the entry at run time, which needs the virtual module too.
			"bunfig.toml": 'preload = ["./preload.ts"]\n',
			"preload.ts": `Bun.plugin({ name: "virtual", setup(build) {\n${virtual}} });\n`,
			"plugin.ts":
				`export default { name: "rewrite", setup(build) {\n${virtual}` +
				'  build.onLoad({ filter: /config\\.ts$/ }, async ({ path }) => ({ contents: (await Bun.file(path).text()).replace("original", "rewritten"), loader: "ts" }));\n' +
				"} };\n",
			"config.ts": 'export const NAME = "original";\n',
			"named.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { NAME } from "./config.ts";\nimport { greeting } from "./virtual.ts";\nexport const named = defineCommand(NAME, {}, (c) => c.action(({ stdout }) => stdout(greeting)));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { named } from "./named.ts";\nawait new Crust("pluginapp", {}).add(named).execute();\n',
		});
		await build({ cwd: dir, typecheck: false, onLog: () => {} });
		expect(
			runBundle("node", join(dir, ".crust", "root", "bin", "pluginapp.js"), "rewritten"),
		).toMatchObject({ status: 0, stdout: "hi\n" });
	}, 60_000);

	it.each(["minimal", "man"])(
		"does not allocate a WeakRef for a %s package",
		async (kind) => {
			const dir = project(kind, {
				"package.json": JSON.stringify({
					name: "ship",
					version: "1.0.0",
					bin: { ship: "cli.ts" },
					crust: { runtime: "bun", artifact: "package" },
				}),
				"cli.ts": `import { Crust } from "@crustjs/core";
${kind === "man" ? 'import { man } from "@crustjs/man";' : ""}
await new Crust("ship", {version: "1.0.0"})${kind === "man" ? ".extend(man())" : ""}.action(() => {}).execute();`,
			});
			if (kind === "man") {
				symlinkSync(
					packageDir("@crustjs/man"),
					join(dir, "node_modules", "@crustjs", "man"),
					"dir",
				);
			}
			await build({ cwd: dir, typecheck: false, onLog: () => {} });
			const text = readFileSync(join(dir, ".crust", "root", "bin", "ship.js"), "utf8");
			expect(text.includes("WeakRef")).toBe(false);
		},
		60_000,
	);

	it("uses staged completions only for the validated entry, not a same-name app", async () => {
		const dir = project("completion", {
			"package.json": JSON.stringify({
				name: "ship",
				version: "1.0.0",
				bin: { ship: "cli.ts" },
				crust: { runtime: "bun", artifact: "package" },
			}),
			"cli.ts": `import { Crust, run } from "@crustjs/core";
import { completion } from "@crustjs/completion";
const inner = new Crust("ship", {version: "2.0.0"}).extend(completion());
await new Crust("ship", {version: "1.0.0"})
  .extend(completion({command: "shell"}))
  .command("deploy", c => c.flags({ region: { type: "string", complete: word => [word + "-west"] } }).action(() => {}))
  .action(async ({stdout}) => {
    const result = await run(inner, ["completion"], {args: {shell: "bash"}});
    if (result.status === "completed") stdout(result.result);
  }).execute();`,
		});
		symlinkSync(
			packageDir("@crustjs/completion"),
			join(dir, "node_modules", "@crustjs", "completion"),
			"dir",
		);
		const root = join(dir, ".crust", "root");
		const bin = join(root, "bin", "ship.js");
		const options = { cwd: dir, typecheck: false, onLog: () => {} };
		await build(options);
		const staged = join(root, "completions", "ship");
		const original = readFileSync(staged, "utf8");
		writeFileSync(staged, "staged");
		expect(runBundle("bun", bin, "shell", "bash")).toMatchObject({ status: 0, stdout: "staged\n" });
		const out = join(dir, "out");
		expect(runBundle("bun", bin, "shell", "fish", "--output-dir", out).status).toBe(0);
		for (const name of ["ship", "_ship", "ship.fish", "ship.ps1"]) {
			expect(readFileSync(join(out, name), "utf8")).toBe(
				readFileSync(join(root, "completions", name), "utf8"),
			);
		}
		expect(runBundle("bun", bin, "__complete", "--", "ship deploy --region", "us").stdout).toBe(
			"us-west\n",
		);
		expect(runBundle("bun", bin).stdout).toContain("# completion script for ship v2.0.0");
		// npm can omit a script, e.g. a bin name ending in .orig.
		rmSync(staged);
		expect(runBundle("bun", bin, "shell", "bash").stdout).toBe(`${original}\n`);
		expect(runBundle("bun", bin, "shell", "bash", "--output-dir", out).status).toBe(0);
		expect(readFileSync(join(out, "ship"), "utf8")).toBe(original);
		await build({ ...options, validate: false });
		expect(runBundle("bun", bin, "shell", "bash").stdout).toBe(`${original}\n`);
	}, 60_000);

	it("searches the validated bin's catalog without materializing unrelated commands", async () => {
		const dir = project("search", {
			"package.json": JSON.stringify({
				name: "suite",
				version: "1.0.0",
				bin: { ship: "ship.ts", admin: "admin.ts" },
				crust: { runtime: "bun", artifact: "package" },
			}),
			...Object.fromEntries(
				["ship", "admin"].map((name) => [
					`${name}.ts`,
					`import { Crust } from "@crustjs/core";
import { search } from "@crustjs/extensions";
await new Crust("${name}").extend(search({command: "find"}))
  .command("rotate", {description: "Rotate ${name} keys"}, c => {
    if (typeof __CRUST_BUILT__ !== "undefined") console.error("materialized");
    return c.action(() => {});
  }).execute();`,
				]),
			),
		});
		symlinkSync(
			packageDir("@crustjs/extensions"),
			join(dir, "node_modules", "@crustjs", "extensions"),
			"dir",
		);
		const options = { cwd: dir, typecheck: false, onLog: () => {} };
		for (const validate of [true, false]) {
			await build({ ...options, validate });
			for (const name of ["ship", "admin"]) {
				const bin = join(dir, ".crust", "root", "bin", `${name}.js`);
				expect(runBundle("bun", bin, "find", "keys")).toEqual({
					status: 0,
					stdout: `${name} rotate  Rotate ${name} keys\n`,
					stderr: validate ? "" : "materialized\n",
				});
			}
		}
	}, 60_000);

	it("preserves static import side effects and defers only the action's dynamic import", async () => {
		const dir = project("imports", {
			"package.json": JSON.stringify({
				name: "probe",
				version: "0.1.0",
				bin: { probe: "cli.ts" },
				crust: { runtime: "node", artifact: "package" },
			}),
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { deploy } from "./deploy.ts";\nawait new Crust("probe").add(deploy).action(({ stdout }) => stdout("root")).execute();\n',
			"deploy.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { label } from "./setup.ts";\nexport const deploy = defineCommand("deploy", { description: "Deploy" }, c => c.action(async ({ stdout }) => stdout(label + (await import("./heavy.ts")).value)));\n',
			"setup.ts": 'console.log("setup");\nexport const label = "ran ";\n',
			"heavy.ts": 'console.log("heavy");\nexport const value = "deploy";\n',
		});
		await build({ cwd: dir, typecheck: false, onLog: () => {} });
		const bin = join(dir, ".crust", "root", "bin", "probe.js");
		expect(runBundle("node", bin)).toMatchObject({ status: 0, stdout: "setup\nroot\n" });
		expect(runBundle("node", bin, "deploy")).toMatchObject({
			status: 0,
			stdout: "setup\nheavy\nran deploy\n",
		});
	}, 60_000);
});
