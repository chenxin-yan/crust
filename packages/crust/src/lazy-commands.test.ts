import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { requireTool } from "../tests/helpers.ts";
import { build } from "./build.ts";
import { discoverLazyCommands, execScriptBuild } from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import { commandModuleSource } from "./lazy-commands.ts";

const READS = (name: string, foreign: string) =>
	`const ${name} reads ${foreign} as the module loads`;
const RUNS = (name: string) => `runs code as it loads (const ${name})`;

describe("commandModuleSource", () => {
	const core = 'import { defineCommand } from "@crustjs/core";\n';
	const deploy = (recipeBody: string) =>
		`${core}export const deploy = defineCommand("deploy", { description: "Deploy" }, (c) => c.action(() => ${recipeBody}));\n`;

	it("maps each export to its local const", () => {
		expect(
			commandModuleSource(
				`${core}const a = defineCommand("a", { description: "a: }" }, (c) => c.action(({ stdout }) => stdout(\`\${"}"}\`)));\n` +
					"const re = /[}/]/g;\nfunction helper() {\n  return re;\n}\nexport { a as b, a };\n" +
					'export const deploy = defineCommand("deploy", {}, (c) => c.action(() => ({ deploy: 1 }))).as("ship");\n',
			),
		).toEqual({ exports: { b: "a", a: "a", deploy: "deploy" }, exportsDefinition: true });
	});

	// Each of these misleads a hand-written tokenizer; the module stays lazy.
	it.each([
		["a regular expression after )", "function f(a) {\n  if (a) /}/.test(a);\n}\n"],
		["a regular expression after }", 'function f() {\n  {}\n  /re}/.test("x");\n}\n'],
		["division after an identifier", "const half = (n) => n / 2 / 1;\n"],
		["nested template literals", 'const t = (x) => `a${`b${"}`"}${x}`}c`;\n'],
		["optional chaining", 'const f = (o) => o?.a?.(1) ?? o?.["b"];\n'],
		["an arrow that calls things", "const run = () => open().then((db) => db.close());\n"],
		[
			"a signed number and a negated literal",
			"const RETRIES = -1;\nconst OFF = !1;\nconst T = `${-2}`;\n",
		],
		[
			"plain data",
			'const config = { name: "x", list: [1, "two", null, { deep: true }], tag: `v${1}` };\n',
		],
	])("lets a module with %s be lazy", (_, body) => {
		const js = `${body}${deploy("1")}`;
		expect(commandModuleSource(js)).toEqual({
			exports: { deploy: "deploy" },
			exportsDefinition: true,
		});
	});

	it("lets a module that calls defineCommand() on Core's namespace be lazy", () => {
		expect(
			commandModuleSource(
				'import * as crust from "@crustjs/core";\nexport const more = crust.defineCommand("more", { description: "More" }, (c) => c).as("extra");\n',
			),
		).toEqual({ exports: { more: "more" }, exportsDefinition: true });
	});

	// Core's namespace is not a value to read as text, and its other members are not defineCommand.
	it.each([
		[
			"converts Core's namespace",
			"const t = `${crust}`;",
			"const t reads crust as the module loads",
		],
		["calls another member of it", "const t = crust.other();", "runs code as it loads (const t)"],
	])("keeps a module that %s eager", (_, body, reason) => {
		expect(
			commandModuleSource(`import * as crust from "@crustjs/core";\n${body}\n${deploy("1")}`),
		).toMatchObject({ exports: {}, reason });
	});

	it.each([
		["a self-reference", deploy("run(deploy)"), "refers to its own export deploy"],
		["a shorthand property", deploy("({ deploy })"), "refers to its own export deploy"],
		[
			"a side-effect-only import",
			`import "./polyfill.ts";\n${deploy("1")}`,
			'has a side-effect-only import of "./polyfill.ts"',
		],
		[
			"a default export",
			`${core}export default defineCommand("x", {}, (c) => c);\n`,
			"has a default export",
		],
		["a re-export", `export { a } from "./a.ts";\n${deploy("1")}`, 're-exports from "./a.ts"'],
		["a star re-export", `export * from "./a.ts";\n${deploy("1")}`, 're-exports from "./a.ts"'],
		[
			"top-level code",
			`import { x } from "y";\nx();\n${deploy("1")}`,
			"has a top-level expression statement",
		],
		["a let", `let a = 1;\n${deploy("a")}`, "has a top-level let declaration"],
		[
			"a class with a static block",
			`class K {\n  static {\n    run();\n  }\n}\n${deploy("1")}`,
			"has a top-level class declaration",
		],
		[
			"an exported function",
			`export function format() {\n}\n${deploy("1")}`,
			"exports a function declaration format, which is not a command definition",
		],
		[
			"a destructuring const",
			`const { a } = b;\n${deploy("a")}`,
			"declares a top-level object pattern const",
		],
		[
			"a const with a call initializer",
			`const db = open();\n${deploy("db")}`,
			"runs code as it loads (const db)",
		],
		[
			"a const with a member call",
			`const z = schema.object();\n${deploy("z")}`,
			"runs code as it loads (const z)",
		],
		[
			"a const with new",
			`const when = new Date(0);\n${deploy("when")}`,
			"runs code as it loads (const when)",
		],
		[
			"a const with a tagged template",
			"const q = sql`select 1`;\n" + deploy("q"),
			"runs code as it loads (const q)",
		],
		[
			"a const with await",
			`const v = await load();\n${deploy("v")}`,
			"runs code as it loads (const v)",
		],
		[
			"defineCommand() not from @crustjs/core",
			'import { defineCommand } from "./mine.ts";\nexport const deploy = defineCommand("deploy", {}, (c) => c);\n',
			"runs code as it loads (const deploy)",
		],
		["a read of import.meta", deploy("import.meta.url"), "reads import.meta"],
		["a read of require", deploy('require("x")'), "reads require"],
		[
			"an exported function declaration",
			`function a() {\n}\nexport { a };\n${deploy("1")}`,
			"exports a, which is not a const declared in it",
		],
	])("keeps a module with %s eager", (_, js, reason) => {
		expect(commandModuleSource(js).reason).toBe(reason);
	});

	// What a top-level const reads as the module loads must be the module's own: from source the
	// value is taken at start-up, behind a stand-in when the command first runs.
	const saving = (declaration: string) =>
		`${core}import { value } from "./state.ts";\n${declaration}\nexport const show = defineCommand("show", {}, (c) => c.action(({ stdout }) => stdout(String(saved))));\n`;
	it.each([
		["an import", saving("const saved = value;"), READS("saved", "value")],
		[
			"an import inside an object",
			saving("const saved = { now: [value] };"),
			READS("saved", "value"),
		],
		["a global", saving("const saved = process;"), READS("saved", "process")],
		[
			"an import named undefined",
			`${core}import { value as undefined } from "./state.ts";\nconst saved = undefined;\nexport const show = defineCommand("show", {}, (c) => c.action(({ stdout }) => stdout(String(saved))));\n`,
			READS("saved", "undefined"),
		],
	])("keeps a module whose top-level const reads %s eager", (_, js, reason) => {
		expect(commandModuleSource(js).reason).toBe(reason);
	});

	// Converting an object to text calls its toString, which is code that runs as the module loads.
	it.each([
		[
			"a template substitution that is an object",
			saving("const saved = `${{ toString: () => process.cwd() }}`;"),
		],
		[
			"a template substitution that names an object",
			saving("const where = { toString: () => process.cwd() };\nconst saved = `in ${where}`;"),
		],
		[
			"a computed key that is an object",
			saving("const saved = { [{ toString: () => process.cwd() }]: 1 };"),
		],
		[
			"a template substitution that is an array",
			saving("const saved = `${[{ toString: () => process.cwd() }]}`;"),
		],
		["a template substitution that is defineCommand", saving("const saved = `${defineCommand}`;")],
		["an object with a getter", saving("const saved = { get where() { return process.cwd(); } };")],
		[
			"an object with a setter",
			saving("const saved = { set where(value) { process.chdir(value); } };"),
		],
		["a template substitution that is the const itself", saving("const saved = `${saved}`;")],
	])("keeps a module with %s eager", (_, js) => {
		expect(commandModuleSource(js).reason).toBe(RUNS("saved"));
	});

	it.each([
		[
			"a template of literals and its own text const",
			saving('const who = "world";\nconst saved = `hello ${who} ${1} ${`x`}`;'),
		],
		[
			"a computed key that is its own text const",
			saving('const key = "k";\nconst saved = { [key]: 1 };'),
		],
	])("lets a module with %s be lazy", (_, js) => {
		expect(commandModuleSource(js)).toEqual({ exports: { show: "show" }, exportsDefinition: true });
	});

	it.each([
		["its own function", saving("function own() {}\nconst saved = own;")],
		["an earlier const of its own", saving('const first = "a";\nconst saved = { first };')],
		["an import only inside a function", saving("const saved = () => value;")],
		["undefined, NaN and Infinity", saving("const saved = [undefined, NaN, Infinity];")],
	])("lets a module whose top-level const reads %s be lazy", (_, js) => {
		expect(commandModuleSource(js)).toEqual({ exports: { show: "show" }, exportsDefinition: true });
	});

	// A stub copies a command's name and metadata at build time: they must be the same on every machine.
	const metadata = (args: string) =>
		`${core}export const deploy = defineCommand(${args}, (c) => c.action(() => 1));\n`;
	it.each([
		["a local const of plain data", `const NAME = "deploy";\n${metadata("NAME, {}")}`],
		[
			"a nested object reading a local const",
			`const ALIASES = ["ship"];\nconst EXAMPLE = { text: "deploy now" };\n${metadata('"deploy", { description: `d`, aliases: ALIASES, examples: [EXAMPLE] }')}`,
		],
		["undefined", metadata('"deploy", { description: undefined }')],
		["a signed number", metadata('"deploy", { description: "d", priority: -1 }')],
		[
			"a recipe in a local const",
			`${core}const run = (c) => c;\nexport const deploy = defineCommand("deploy", run);\n`,
		],
	])("lets a module whose command metadata holds %s be lazy", (_, js) => {
		expect(commandModuleSource(js)).toEqual({
			exports: { deploy: "deploy" },
			exportsDefinition: true,
		});
	});

	it.each([
		[
			"an imported name",
			`import { NAME } from "./config.ts";\n${metadata("NAME, {}")}`,
			"the import NAME",
		],
		[
			"an imported constant through a local const",
			`import { BASE } from "./config.ts";\nconst NAME = BASE;\n${metadata('NAME, { description: "d" }')}`,
			"the import BASE",
		],
		[
			"an import in nested metadata",
			`import { TEXT } from "./config.ts";\nconst DOCS = { examples: [{ text: \`\${TEXT}\` }] };\n${metadata('"deploy", DOCS')}`,
			"the import TEXT",
		],
		["a bare global", metadata('"deploy", { description: NaN }'), "the global NaN"],
		[
			"a renaming .as()",
			`import { NAME } from "./config.ts";\n${metadata('"deploy", {}').replace(");\n", ").as(NAME);\n")}`,
			"the import NAME",
		],
		[
			"a function declaration",
			`function name() {\n}\n${metadata('"deploy", { description: name }')}`,
			"the function name",
		],
	])("keeps a module whose command metadata reads %s eager", (_, js, read) => {
		expect(commandModuleSource(js).reason).toBe(`the name or metadata of deploy reads ${read}`);
	});

	// A member expression is not plain data to the const rule, which keeps these eager first.
	it.each([
		["a global", metadata('"deploy", { hidden: globalThis.hidden }')],
		["an environment variable", metadata('process.env.APP_NAME ?? "deploy", {}')],
	])("keeps a module whose command metadata reads %s eager", (_, js) => {
		expect(commandModuleSource(js).reason).toBe("runs code as it loads (const deploy)");
	});

	// A stub would copy the definition the name holds at build time: an imported one loses its
	// identity and a name computed from the environment. A local alias is kept too, conservatively:
	// `export { a as b }` exports the module's own definition under another name.
	it.each([
		[
			"an imported definition",
			'import { shared } from "./shared.ts";\n',
			"export const run = shared;\n",
		],
		["a local alias", 'const a = defineCommand("a", {}, (c) => c);\n', "export const run = a;\n"],
		[
			"an object of definitions",
			"",
			'export const run = { a: defineCommand("a", {}, (c) => c) };\n',
		],
	])("keeps a module exporting a const that is %s eager", (_, before, after) => {
		expect(
			commandModuleSource(`${core}${before}${deploy("1").slice(core.length)}${after}`),
		).toEqual({
			exports: {},
			exportsDefinition: true,
			reason: "exports run, whose value is not a defineCommand() call in it",
		});
	});

	it("keeps a module whose source does not parse eager", () => {
		expect(commandModuleSource("const a = `x;\n").reason).toMatch(
			/^its source could not be parsed \(/,
		);
	});
});
const packageDir = (name: string) => {
	let dir = dirname(fileURLToPath(import.meta.resolve(name)));
	while (!existsSync(join(dir, "package.json"))) {
		dir = dirname(dir);
	}
	return dir;
};
const bun = which("bun");
const node = which("node");

/** What a build says of lazy loading: its Commands step without the time, each command's row, and why modules stayed eager. */
const lazyLines = (logged: ReadonlyArray<string>) =>
	logged.flatMap((text) => {
		const line = text.replace(/\s+\d+(?:\.\d)? m?s$/, "");
		return /^[✓!] Commands |^[│ ]*[┌├└─] [○●·] |^Kept eager$|^ {2}\S/.test(line)
			? [line.replaceAll(/(?<=\S) {2,}/g, "  ")]
			: [];
	});

const settings = (cwd: string): BundleSettings => ({
	cwd,
	minify: false,
	envFiles: [],
	define: {},
	bunPlugins: [],
	external: [],
});

/** A module that defines and exports the command `name`, which prints its name. */
const command = (name: string, body = "") =>
	`import { defineCommand } from "@crustjs/core";\n${body}export const ${name} = defineCommand("${name}", { description: "Run ${name}" }, (c) => c.action(({ stdout }) => stdout("${name}")));\n`;

/** A module that exports a `list` command, which prints `group`. */
const listModule = (group: string, body = "") =>
	`import { defineCommand } from "@crustjs/core";\n${body}export const list = defineCommand("list", { description: "List ${group}" }, (c) => c.action(({ stdout }) => stdout("${group}")));\n`;

/** A module that exports the command `name`, parent of the `list` in `<name>-list.ts`. */
const groupModule = (name: string, more = "") =>
	`import { defineCommand } from "@crustjs/core";\nimport { list } from "./${name}-list.ts";\nexport const ${name} = defineCommand("${name}", { description: "Manage ${name}" }, (c) => c.add(list)${more});\n`;

/** A module that exports a `hello` command, which prints `platform`. */
const helloModule = (platform: string) =>
	`import { defineCommand } from "@crustjs/core";\nexport const hello = defineCommand("hello", { description: "Run hello" }, (c) => c.action(({ stdout }) => stdout("${platform}")));\n`;

/** What the `resolved` command of a Node bundle prints. */
const resolvedOutput = (bundle: string) =>
	spawnSync(requireTool("node"), [bundle, "resolved"], { encoding: "utf8", timeout: 10_000 })
		.stdout;

/** Runs a Node bundle without colour. */
const runBundle = (bundle: string, args: Array<string>, env: Record<string, string> = {}) => {
	const result = spawnSync(requireTool("node"), [bundle, ...args], {
		encoding: "utf8",
		timeout: 10_000,
		env: { ...process.env, ...env, NO_COLOR: "1" },
	});
	return { stdout: result.stdout, stderr: result.stderr, status: result.status };
};

describe.skipIf(bun === null || node === null)("lazy command modules", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-lazy-commands-"));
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

	// Two commands named `list`, an `.as()` copy through a barrel, a `require()`d module, a module
	// that imports the entry, `.command()` children, and an Extension's command: a name alone would not say which module
	// defines which, and asking a module for its exports would wait on the entry for ever.
	it("prints each command with the module that defines it and whether it loads on use", async () => {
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
			"user-list.ts": listModule("user", 'console.error("[load] user-list");\n'),
			"admin.ts": groupModule("admin"),
			"team.ts": groupModule("team"),
			"team-list.ts": listModule("team", 'console.error("[load] team-list");\n'),
			// In the project, though its name starts with two dots.
			"..dots.ts": command("dots"),
			"admin-list.ts": listModule("admin", 'console.error("[load] admin-list");\n'),
			"group.ts":
				'import { defineCommand } from "@crustjs/core";\nexport const group = defineCommand("group", { description: "Group" }, (c) => c.command("info", {}, (i) => i.action(({ stdout }) => stdout("info"))));\n',
			"hello.ts": command("hello"),
			"barrel.ts": 'export { hello } from "./hello.ts";\n',
			"required.ts": command("required"),
			"back.ts": command("back", 'import { label } from "./cli.ts";\nconst other = () => label;\n'),
			"node_modules/fake-ext/package.json":
				'{ "name": "fake-ext", "version": "1.0.0", "type": "module", "main": "index.js" }',
			"node_modules/fake-ext/index.js":
				'import { defineCommand, defineExtension } from "@crustjs/core";\nexport const fake = defineExtension("fake:ext").add(defineCommand("extra", {}, (c) => c.command("more", {}, (m) => m.action(() => {})))).add(defineCommand("__internal", { hidden: true }, (c) => c.action(() => {})));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { db } from "./db.ts";\nimport { user } from "./user.ts";\nimport { admin } from "./admin.ts";\nimport { team } from "./team.ts";\nimport { dots } from "./..dots.ts";\nimport { hello } from "./barrel.ts";\nimport { back } from "./back.ts";\nimport { fake } from "fake-ext";\nimport { group } from "./group.ts";\nimport { defineExtension } from "@crustjs/core";\nconst { required } = require("./required.ts");\nrequire("./admin-list.ts");\nexport const label = "entry";\nawait new Crust("treeapp", { description: "Tree" }).add(db, user, admin, team, dots, hello, hello.as("hi"), required, back).command("inline", {}, (c) => c.action(() => { require("./user-list.ts"); })).extend(fake, defineExtension("local:ext").add(group)).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual([
			"┌ ○ db  db.ts",
			"│ ├ ○ list  db-list.ts",
			// Made in the recipe of db, so it loads when db does.
			"│ └ ○ ping",
			"├ ○ user  user.ts",
			// Neither is a stand-in, and besides its lazy group the entry reaches each by require():
			// user-list.ts in an action, admin-list.ts as it loads. The build cannot tell which runs.
			"│ └ · list",
			"├ ○ admin  admin.ts",
			"│ └ · list",
			"├ ○ team  team.ts",
			// Not a stand-in, and only the lazy team.ts imports it: out of startup, in with team.
			"│ └ ○ list  team-list.ts · loads with its importer",
			"├ ○ dots  ..dots.ts",
			"├ ○ hello  hello.ts",
			"├ ○ hi  hello.ts",
			"├ ○ required  required.ts",
			"├ ● back  back.ts",
			"├ ● inline",
			// Defined in a dependency: what it loads, and when, is the Extension's to decide.
			"├ · extra  fake:ext",
			"│ └ · more",
			// Added by an Extension of the project: its file is known, and its .command() child follows it.
			"└ ○ group  group.ts",
			"  └ ○ info",
			"Kept eager",
			"  admin-list.ts  has a top-level expression statement",
			"  back.ts  imports the entry",
			"  team-list.ts  has a top-level expression statement",
			"  user-list.ts  has a top-level expression statement",
		]);
		const run = (...argv: Array<string>) => {
			const { stdout, stderr } = spawnSync(
				requireTool("node"),
				[join(dir, ".crust", "root", "bin", "treeapp.js"), ...argv],
				{
					encoding: "utf8",
					timeout: 10_000,
					env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
				},
			);
			return stdout + stderr;
		};
		expect(
			[["db", "list"], ["db", "ping"], ["hi"], ["required"], ["back"], ["group", "info"]].map(
				(argv) => run(...argv),
			),
		).toEqual(
			["db\n", "pong\n", "hello\n", "required\n", "back\n", "info\n"].map(
				// The entry's top-level require() loads admin-list.ts on every run.
				(printed) => `${printed}[load] admin-list\n`,
			),
		);
		// The require() in an action never ran: user-list.ts loads with user.
		expect(run("user", "list")).toBe("user\n[load] admin-list\n[load] user-list\n");
		// As its row says: team-list.ts loads with team, even for team's own help.
		expect(run("team")).toContain("[load] team-list\n");
	}, 60_000);

	// The entry runs in Bun, so it defines `hello` in on-bun.ts; the Node target bundles on-node.ts.
	it("leaves a command unchecked when Bun defines it in a file the target does not load", async () => {
		const dir = project("conditional-command", {
			"package.json": JSON.stringify({
				name: "condapp",
				version: "0.1.0",
				bin: { condapp: "cli.ts" },
				imports: { "#hello": { bun: "./on-bun.ts", default: "./on-node.ts" } },
				crust: { runtime: "node", artifact: "package" },
			}),
			"on-bun.ts": helloModule("bun"),
			"on-node.ts": helloModule("node"),
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { hello } from "#hello";\nawait new Crust("condapp", { description: "Cond" }).add(hello).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual(["─ · hello"]);
		const result = spawnSync(
			requireTool("node"),
			[join(dir, ".crust", "root", "bin", "condapp.js"), "hello"],
			{
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			},
		);
		expect(result.stdout).toBe("node\n");
	}, 60_000);

	// The build's graph is the target's; the entry runs in Bun, which may resolve another file.
	it("builds a command module whose import the package.json imports field resolves per runtime", async () => {
		const dir = project("conditional", {
			"package.json": JSON.stringify({
				name: "condapp",
				version: "0.1.0",
				bin: { condapp: "cli.ts" },
				imports: { "#platform": { bun: "./on-bun.ts", default: "./on-node.ts" } },
				crust: { runtime: "node", artifact: "package" },
			}),
			"on-bun.ts": 'export const platform = "bun";\n',
			"on-node.ts":
				'if (process.versions.bun !== undefined) {\n\tprocess.exit(7);\n}\nexport const platform = "node";\n',
			"hello.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { platform } from "#platform";\nexport const hello = defineCommand("hello", { description: "Run hello" }, (c) => c.action(({ stdout }) => stdout(platform)));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("condapp", { description: "Cond" }).add(hello).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual(["─ ○ hello  hello.ts"]);
		const result = spawnSync(
			requireTool("node"),
			[join(dir, ".crust", "root", "bin", "condapp.js"), "hello"],
			{
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			},
		);
		expect(result.stdout).toBe("node\n");
	}, 60_000);

	it("keeps each command module that does not qualify eager, with its reason", async () => {
		const modules = {
			lazy: command("lazy"),
			self: `import { defineCommand } from "@crustjs/core";\nexport const self = defineCommand("self", {}, (c) => c.action(({ stdout }) => stdout(self.name)));\n`,
			helper: `${command("helper")}export function format() {\n}\n`,
			fallback: `import { defineCommand } from "@crustjs/core";\nexport default defineCommand("fallback", {}, (c) => c);\n`,
			// An Extension may spread its own key over defaults, where a property set to undefined counts.
			dated: `import { defineCommand } from "@crustjs/core";\nexport const dated = defineCommand("dated", { description: "d", when: { at: undefined } }, (c) => c);\n`,
			side: command("side", 'import "./polyfill.ts";\n'),
			effect: command("effect", "globalThis.effect = 1;\n"),
			backed: command("backed", 'import { ran } from "./cli.ts";\nconst other = () => ran;\n'),
			cycleA: command(
				"cycleA",
				'import { cycleB } from "./cycleB.ts";\nconst other = () => cycleB;\n',
			),
			cycleB: command(
				"cycleB",
				'import { cycleA } from "./cycleA.ts";\nconst other = () => cycleA;\n',
			),
			awaited: command(
				"awaited",
				'import { value } from "./tla.ts";\nconst other = () => value;\n',
			),
			located: `import { defineCommand } from "@crustjs/core";\nexport const located = defineCommand("located", {}, (c) => c.action(({ stdout }) => stdout(import.meta.url)));\n`,
		};
		const dir = project("reasons", {
			"polyfill.ts": "globalThis.polyfilled = true;\n",
			"tla.ts": "export const value = await Promise.resolve(1);\n",
			"cli.ts":
				Object.keys(modules)
					.map(
						(name) => `import ${name === "fallback" ? name : `{ ${name} }`} from "./${name}.ts";\n`,
					)
					.join("") +
				`export const ran = true;\nconsole.log([${Object.keys(modules).join(", ")}].length);\n`,
			...Object.fromEntries(
				Object.entries(modules).map(([name, source]) => [`${name}.ts`, source]),
			),
		});
		const { modules: lazy, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(Object.keys(lazy)).toEqual([join(dir, "lazy.ts")]);
		expect(lazy[join(dir, "lazy.ts")]).toEqual([
			{ exportNames: ["lazy"], name: "lazy", meta: { description: "Run lazy" } },
		]);
		expect(kept).toEqual([
			"awaited.ts: reaches top-level await in tla.ts",
			"backed.ts: imports the entry",
			"cycleA.ts: is part of an import cycle through cycleB.ts",
			"cycleB.ts: is part of an import cycle through cycleA.ts",
			"dated.ts: its command metadata is not plain data",
			"effect.ts: has a top-level expression statement",
			"fallback.ts: has a default export",
			"helper.ts: exports a function declaration format, which is not a command definition",
			"located.ts: reads import.meta",
			"self.ts: refers to its own export self",
			'side.ts: has a side-effect-only import of "./polyfill.ts"',
		]);
	}, 60_000);

	it("says what the check found on a line when a CLI has no subcommands to list", async () => {
		const dir = project("rootonly", {
			"package.json": JSON.stringify({
				name: "rootonly",
				version: "0.1.0",
				bin: { rootonly: "cli.ts" },
				crust: { runtime: "node", artifact: "package" },
			}),
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nawait new Crust("rootonly", { description: "Root" }).action(() => {}).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual(["✓ Commands  no lazy command modules"]);
	}, 60_000);

	// The dependency exits without the constant, and `Bun` names what the build's own driver calls.
	it("imports command modules with the build's constants, which stay out of the driver", async () => {
		const dir = project("constants", {
			"package.json": JSON.stringify({
				name: "lazyapp",
				version: "0.1.0",
				bin: { lazyapp: "cli.ts" },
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
				'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("lazyapp", { description: "Lazy" }).add(hello).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual(["─ ○ hello  hello.ts"]);
		expect(readdirSync(dir).filter((name) => name.startsWith(".crust-"))).toEqual([]);
		const result = spawnSync(
			requireTool("node"),
			[join(dir, ".crust", "root", "bin", "lazyapp.js"), "hello"],
			{
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			},
		);
		expect(result.stdout).toBe("stable\n");
	}, 60_000);

	// The entry's setup module has not run when the build imports a command module by itself.
	it.each([
		{ ending: 'console.error("not ready");\n\tprocess.exit(1);', said: " (not ready)" },
		{ ending: 'console.log("skipping");\n\tprocess.exit(0);', said: " (skipping)" },
		{
			ending: 'process.stdout.write("skipping\\r\\nmore\\r\\n");\n\tprocess.exit(0);',
			said: " (skipping)",
		},
		{ ending: "process.exit(3);", said: "" },
	])(
		"keeps every command module eager when one ends the process as the build imports it ($ending)",
		async ({ ending, said }) => {
			const dir = project(`exits-${ending.length}`, {
				"setup.ts": "globalThis.ready = true;\n",
				"guard.ts": `if (!globalThis.ready) {\n\t${ending}\n}\nexport const ok = true;\n`,
				"hello.ts": command("hello", 'import { ok } from "./guard.ts";\nconst other = () => ok;\n'),
				"cli.ts":
					'import "./setup.ts";\nimport { hello } from "./hello.ts";\nconsole.log(hello.name);\n',
			});
			expect(await discoverLazyCommands("node", join(dir, "cli.ts"), settings(dir))).toMatchObject({
				modules: {},
				kept: [`all command modules: the run that imports them ended before reporting${said}`],
			});
			expect(readdirSync(dir).filter((name) => name.startsWith(".crust-"))).toEqual([]);
		},
		60_000,
	);

	it("keeps a .js module holding JSX eager, with a line, instead of failing the build", async () => {
		const dir = project("jsx", {
			"tsconfig.json": JSON.stringify({ compilerOptions: { jsx: "react", jsxFactory: "h" } }),
			// Bun's bundler reads a .js file as JSX.
			"view.js":
				"const h = (tag, props, ...kids) => `<${tag}>${kids.join('')}</${tag}>`;\nexport const view = () => <b>hi</b>;\n",
			"hello.ts": command(
				"hello",
				'import { view } from "./view.js";\nconst other = () => view;\n',
			),
			"cli.ts": 'import { hello } from "./hello.ts";\nconsole.log(hello.name);\n',
		});
		const { modules, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(Object.keys(modules)).toEqual([join(dir, "hello.ts")]);
		expect(kept).toEqual(["view.js: its source could not be transpiled (Unexpected <)"]);
	}, 60_000);

	// The real module loads through an onLoad, which tsconfig.json's transpile options do not reach.
	it("keeps a command module eager unless it bundles the same when loaded on use", async () => {
		const dir = project("tsconfig", {
			"package.json": JSON.stringify({ imports: { "#internal/*": "./lib/internal/*.ts" } }),
			"tsconfig.json": JSON.stringify({
				compilerOptions: {
					jsx: "react",
					jsxFactory: "h",
					experimentalDecorators: true,
					baseUrl: ".",
					paths: { "@lib/*": ["lib/*"] },
				},
			}),
			"lib/h.ts":
				"export const h = (tag: string, props: unknown, ...kids: unknown[]) => `${tag}(${kids.join()})`;\n",
			"lib/alias.ts": 'export const alias = "alias";\n',
			"lib/base.ts": 'export const base = "base";\n',
			"lib/internal/x.ts": 'export const x = "internal";\n',
			"data.json": JSON.stringify({ version: "1.2.3" }),
			"cmds/sibling.ts": 'export const sibling = "sibling";\n',
			"cmds/view.tsx": command(
				"view",
				'import { h } from "../lib/h.ts";\nconst other = () => <b>x</b>;\n',
			),
			"cmds/deco.ts": command(
				"deco",
				"const other = () => {\n  const seen: string[] = [];\n  const tag = (cls: any) => { seen.push(cls.name); };\n  @tag class Job {}\n  return seen;\n};\n",
			),
			"cmds/resolved.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { alias } from "@lib/alias";\nimport { base } from "lib/base";\nimport { x } from "#internal/x";\nimport { sibling } from "./sibling.ts";\nimport { version } from "../data.json";\nexport const resolved = defineCommand("resolved", {}, (c) => c.action(({ stdout }) => stdout([alias, base, x, sibling, version].join(" "))));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { view } from "./cmds/view.tsx";\nimport { deco } from "./cmds/deco.ts";\nimport { resolved } from "./cmds/resolved.ts";\nawait new Crust("tsapp", {}).add(view).add(deco).add(resolved).execute();\n',
		});
		const { modules, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(Object.keys(modules)).toEqual([join(dir, "cmds", "resolved.ts")]);
		expect(kept).toEqual([
			"cmds/deco.ts: bundles to other code when loaded on use (a tsconfig.json option such as jsxFactory)",
			"cmds/view.tsx: bundles to other code when loaded on use (a tsconfig.json option such as jsxFactory)",
		]);
		expect(readdirSync(dir).filter((name) => name.startsWith(".crust-"))).toEqual([]);
		const lazyBundle = join(dir, "lazy", "cli.js");
		const eagerBundle = join(dir, "eager", "cli.js");
		await execScriptBuild("node", join(dir, "cli.ts"), lazyBundle, {
			...settings(dir),
			lazyCommands: modules,
		});
		await execScriptBuild("node", join(dir, "cli.ts"), eagerBundle, settings(dir));
		expect(resolvedOutput(lazyBundle)).toBe("alias base internal sibling 1.2.3\n");
		expect(resolvedOutput(lazyBundle)).toBe(resolvedOutput(eagerBundle));
	}, 60_000);

	it.each([
		{ lazy: true, validate: true, line: true },
		{ lazy: false, validate: true, line: false },
		{ lazy: true, validate: false, line: false },
	])(
		"stubs command modules in a built package only with crust.lazy and the Command Snapshot (lazy: $lazy, validate: $validate)",
		async ({ lazy, validate, line }) => {
			const dir = project(`build-${lazy}-${validate}`, {
				"package.json": JSON.stringify({
					name: "lazyapp",
					version: "0.1.0",
					bin: { lazyapp: "cli.ts" },
					crust: { runtime: "node", artifact: "package", lazy },
				}),
				"hello.ts": command("hello"),
				"cli.ts":
					'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("lazyapp", { description: "Lazy" }).add(hello).execute();\n',
			});
			const logged: Array<string> = [];
			await build({ cwd: dir, typecheck: false, validate, onLog: (text) => logged.push(text) });
			expect(lazyLines(logged)).toEqual(line ? ["─ ○ hello  hello.ts"] : []);
			const bin = join(dir, ".crust", "root", "bin");
			const result = spawnSync(requireTool("node"), [join(bin, "lazyapp.js"), "hello"], {
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			});
			expect(result.stdout).toBe("hello\n");
		},
		60_000,
	);

	// Bun.Transpiler folds these by default, so the shape check saw a literal name, while the stub
	// copied the name an import evaluated and the eager bundle folds NODE_ENV to "development".
	it.each(
		(["bun", "node"] as const).flatMap((target) =>
			[
				'process.env.NODE_ENV === "development"',
				'process.env.BUN_ENV === "development"',
				"process.browser",
			].map((condition) => ({ target, condition })),
		),
	)(
		"keeps a $target command module whose name reads $condition eager",
		async ({ target, condition }) => {
			const dir = project(`folded-${target}-${condition.replaceAll(/\W/g, "")}`, {
				"serve.ts": `import { defineCommand } from "@crustjs/core";\nexport const serve = defineCommand(${condition} ? "debug" : "serve", {}, (c) => c.action(({ stdout }) => stdout("ran")));\n`,
				"cli.ts":
					'import { Crust } from "@crustjs/core";\nimport { serve } from "./serve.ts";\nawait new Crust("envapp", {}).add(serve).execute();\n',
			});
			const { modules, kept } = await discoverLazyCommands(
				target,
				join(dir, "cli.ts"),
				settings(dir),
			);
			expect({ modules, kept }).toEqual({
				modules: {},
				kept: ["serve.ts: runs code as it loads (const serve)"],
			});
		},
	);

	it("keeps a command module whose name another module computes at run time eager", async () => {
		const dir = project("runtime-name", {
			"package.json": JSON.stringify({
				name: "nameapp",
				version: "0.1.0",
				bin: { nameapp: "cli.ts" },
				crust: { runtime: "node", artifact: "package" },
			}),
			"config.ts": 'export const NAME = process.env.APP_DEPLOY_NAME ?? "deploy";\n',
			"named.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { NAME } from "./config.ts";\nexport const named = defineCommand(NAME, {}, (c) => c.action(({ stdout }) => stdout(`ran ${NAME}`)));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { named } from "./named.ts";\nawait new Crust("nameapp", {}).add(named).execute();\n',
		});
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual([
			"─ ● deploy  named.ts",
			"Kept eager",
			"  named.ts  the name or metadata of named reads the import NAME",
		]);
		const result = spawnSync(
			requireTool("node"),
			[join(dir, ".crust", "root", "bin", "nameapp.js"), "ship"],
			{
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, APP_DEPLOY_NAME: "ship", NODE_DISABLE_COMPILE_CACHE: "1" },
			},
		);
		expect(result.stdout).toBe("ran ship\n");
	}, 60_000);

	it("keeps every command module eager when crust.bunPlugins is set", async () => {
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
		const logged: Array<string> = [];
		await build({ cwd: dir, typecheck: false, onLog: (text) => logged.push(text) });
		expect(lazyLines(logged)).toEqual([
			"! Commands  all command modules kept eager · crust.bunPlugins is set",
		]);
		const result = spawnSync(
			requireTool("node"),
			[join(dir, ".crust", "root", "bin", "pluginapp.js"), "rewritten"],
			{
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			},
		);
		expect(result.stdout).toBe("hi\n");
	}, 60_000);

	// The source check allows both; the import check must agree, or a module stays eager unsaid.
	it("loads on use a module with undefined metadata or a namespace import of Core", async () => {
		const dir = project("forms", {
			"unset.ts":
				'import { defineCommand } from "@crustjs/core";\nexport const unset = defineCommand("unset", { description: undefined, aliases: ["u"] }, (c) => c.action(() => {}));\n',
			"spaced.ts":
				'import * as core from "@crustjs/core";\nexport const spaced = core.defineCommand("spaced", { description: "Spaced" }, (c) => c.action(() => {})).as("wide");\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { unset } from "./unset.ts";\nimport { spaced } from "./spaced.ts";\nawait new Crust("forms", {}).add(unset, spaced).execute();\n',
		});
		const { modules, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(kept).toEqual([]);
		expect(modules).toEqual({
			[join(dir, "spaced.ts")]: [
				{ exportNames: ["spaced"], name: "wide", meta: { description: "Spaced" } },
			],
			[join(dir, "unset.ts")]: [
				{ exportNames: ["unset"], name: "unset", meta: { aliases: ["u"] } },
			],
		});
	}, 60_000);

	// A build that is killed cannot clean up, so what it can keep out of the project it does.
	it("keeps its reports and import script out of the project", async () => {
		const dir = project("tempfiles", {
			"seen.ts":
				'import { readdirSync, writeFileSync } from "node:fs";\nimport { join } from "node:path";\nwriteFileSync(join(import.meta.dirname, "seen.json"), JSON.stringify(readdirSync(import.meta.dirname).sort()));\nexport const seen = true;\n',
			"hello.ts": command(
				"hello",
				'import { seen } from "./seen.ts";\nconst other = () => seen;\n',
			),
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("tmp", {}).add(hello).execute();\n',
		});
		const { modules } = await discoverLazyCommands("node", join(dir, "cli.ts"), settings(dir));
		expect(Object.keys(modules)).toEqual([join(dir, "hello.ts")]);
		// What the project held while the import run loaded hello.ts.
		const during: unknown = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8"));
		expect(during).toEqual(["cli.ts", "hello.ts", "node_modules", "seen.ts"]);
	}, 60_000);

	// The real module of a stand-in is listed under the stand-in plugin's own namespace.
	it("names a lazy command module by its file when it cannot keep a static import", async () => {
		const dir = project("external-required", {
			"node_modules/fake-ext/package.json":
				'{ "name": "fake-ext", "version": "1.0.0", "type": "module", "main": "index.js" }',
			"node_modules/fake-ext/index.js": 'export const value = "ext";\n',
			"big.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { value } from "fake-ext";\nexport const big = defineCommand("big", {}, (c) => c.action(({ stdout }) => stdout(value)));\n',
			"cli.ts":
				'import { Crust } from "@crustjs/core";\nawait new Crust("ext", {}).command("go", {}, (c) => c.action(() => void require("./big.ts"))).execute();\n',
		});
		const lazySettings = { ...settings(dir), external: ["fake-ext"] };
		const { modules } = await discoverLazyCommands("node", join(dir, "cli.ts"), lazySettings);
		expect(Object.keys(modules)).toEqual([join(dir, "big.ts")]);
		await expect(
			execScriptBuild("node", join(dir, "cli.ts"), join(dir, "out", "cli.js"), {
				...lazySettings,
				lazyCommands: modules,
			}),
		).rejects.toThrow(
			"big.ts imports fake-ext with a static import, and the entry reaches big.ts only through import() or require().",
		);
	}, 60_000);

	// From source the entry imports big.ts statically, so fake-ext loads at start-up; the one-file
	// bundle imports it at its top, the same. A module reached only through import() would fail the build.
	it.each(["bun", "node"] as const)(
		"builds a %s bundle whose lazy command module imports a crust.external package statically",
		async (target) => {
			const dir = project(`external-${target}`, {
				"node_modules/fake-ext/package.json":
					'{ "name": "fake-ext", "version": "1.0.0", "type": "module", "main": "index.js" }',
				"node_modules/fake-ext/index.js":
					'console.log("ext loaded");\nexport const value = "ext";\n',
				"big.ts":
					'import { defineCommand } from "@crustjs/core";\nimport { value } from "fake-ext";\nexport const big = defineCommand("big", {}, (c) => c.action(({ stdout }) => stdout(value)));\n',
				"cli.ts":
					'import { Crust, defineCommand } from "@crustjs/core";\nimport { big } from "./big.ts";\nconst other = defineCommand("other", {}, (c) => c.action(({ stdout }) => stdout("other")));\nawait new Crust("ext", {}).add(big).add(other).execute();\n',
			});
			const lazySettings = { ...settings(dir), external: ["fake-ext"] };
			const { modules } = await discoverLazyCommands(target, join(dir, "cli.ts"), lazySettings);
			expect(Object.keys(modules)).toEqual([join(dir, "big.ts")]);
			const outfile = join(dir, "out", "cli.js");
			await execScriptBuild(target, join(dir, "cli.ts"), outfile, {
				...lazySettings,
				lazyCommands: modules,
			});
			expect(readdirSync(join(dir, "out"))).toEqual(["cli.js"]);
			const run = (name: string) =>
				spawnSync(target === "bun" ? requireTool("bun") : requireTool("node"), [outfile, name], {
					encoding: "utf8",
					timeout: 10_000,
					env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
				}).stdout;
			expect(run("other")).toBe("ext loaded\nother\n");
			expect(run("big")).toBe("ext loaded\next\n");
		},
		60_000,
	);

	it("keeps definitions identical across importers and loads a command module when it is routed to", async () => {
		const dir = project("identity", {
			"heavy.ts":
				'if (process.env.LAZY_BOOM === "1") throw new Error("boom at load");\nglobalThis.loaded = [...(globalThis.loaded ?? []), "heavy"];\nexport const shout = (text: string) => text.toUpperCase();\n',
			"cmds/deploy.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { shout } from "../heavy.ts";\nconst deploy = defineCommand("deploy", { description: "Deploy it", aliases: ["ship"] }, (c) => c.args({ name: "target", type: "string", required: true }).action(({ args, stdout }) => stdout(shout(args.target))));\nexport { deploy, deploy as release };\n',
			"shared.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { deploy } from "./cmds/deploy.ts";\nimport { deploy as again, release } from "./cmds/deploy";\nexport const check = defineCommand("check", { description: "Check identity" }, (c) => c.action(({ stdout }) => stdout(JSON.stringify({ same: deploy === again, alias: deploy === release, app: deploy === globalThis.appDeploy, loaded: globalThis.loaded ?? [] }))));\n',
			"app.ts":
				'import { Crust, defineCommand } from "@crustjs/core";\nimport { deploy } from "./cmds/deploy.ts";\nimport { check } from "./shared.ts";\nglobalThis.appDeploy = deploy;\nconst group = defineCommand("group", { description: "A group" }, (c) => c.add(deploy));\nexport const app = new Crust("idapp", { description: "Identity" }).add(deploy).add(group).add(check);\n',
			"cli.ts":
				'import { app } from "./app.ts";\nimport { at } from "@crustjs/core";\nif (process.argv[2] === "at") console.log(at(app, ["group", "deploy"]).path.join(" "), JSON.stringify(globalThis.loaded ?? []));\nelse await app.execute();\n',
		});
		const { modules, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(kept).toEqual([]);
		expect(Object.keys(modules).toSorted()).toEqual([
			join(dir, "cmds", "deploy.ts"),
			join(dir, "shared.ts"),
		]);
		const lazyBundle = join(dir, "lazy", "cli.js");
		const eagerBundle = join(dir, "eager", "cli.js");
		await execScriptBuild("node", join(dir, "cli.ts"), lazyBundle, {
			...settings(dir),
			lazyCommands: modules,
		});
		await execScriptBuild("node", join(dir, "cli.ts"), eagerBundle, settings(dir));
		for (const args of [
			["deploy", "x"],
			["ship", "x"],
			["group", "deploy", "y"],
			["--help"],
			["group", "--help"],
			["deploy", "--help"],
			["nope"],
		]) {
			expect(runBundle(lazyBundle, args)).toEqual(runBundle(eagerBundle, args));
		}
		// The tree, the app, a second importer and the definition's second export name hold the same stub; the command module (and the
		// heavy module it imports) loads only when a command needs it.
		expect(JSON.parse(runBundle(lazyBundle, ["check"]).stdout)).toEqual({
			same: true,
			alias: true,
			app: true,
			loaded: [],
		});
		expect(JSON.parse(runBundle(eagerBundle, ["check"]).stdout)).toEqual({
			same: true,
			alias: true,
			app: true,
			loaded: ["heavy"],
		});
		expect(runBundle(lazyBundle, ["at"]).stdout).toBe('group deploy ["heavy"]\n');
		// A module that throws as it loads now throws when its command is routed to.
		const boom = { LAZY_BOOM: "1" };
		expect(runBundle(lazyBundle, ["deploy", "x"], boom)).toMatchObject({ status: 1 });
		expect(runBundle(lazyBundle, ["deploy", "x"], boom).stderr).toContain("boom at load");
		expect(runBundle(lazyBundle, ["group", "--help"], boom)).toEqual(
			runBundle(eagerBundle, ["group", "--help"]),
		);
		expect(runBundle(eagerBundle, ["group", "--help"], boom).stderr).toContain("boom at load");
	}, 60_000);
});
