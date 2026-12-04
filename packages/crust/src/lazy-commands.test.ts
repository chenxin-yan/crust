import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { build } from "./build.ts";
import { discoverLazyCommands, execScriptBuild } from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import { commandModuleSource } from "./lazy-commands.ts";

describe("commandModuleSource", () => {
	const definition = 'import { defineCommand } from "@crustjs/core";\n';

	it("maps each export to its local const", () => {
		expect(
			commandModuleSource(
				`${definition}const a = defineCommand("a", { description: "a: }" }, (c) => c.action(({ stdout }) => stdout(\`\${"}"}\`)));\n` +
					"const re = /[}/]/g;\nfunction helper() {\n  return re;\n}\nexport { a as b, a };\n" +
					'export const deploy = defineCommand("deploy", {}, (c) => c.action(() => ({ deploy: 1 })));\n',
			),
		).toEqual({ exports: { b: "a", a: "a", deploy: "deploy" } });
	});

	it.each([
		[
			"a self-reference",
			`${definition}export const deploy = defineCommand("deploy", {}, (c) => c.action(() => run(deploy)));\n`,
			"refers to its own export deploy besides declaring and exporting it",
		],
		[
			"a side-effect-only import",
			'import "./polyfill.ts";\nexport const a = 1;\n',
			'has a side-effect-only import of "./polyfill.ts"',
		],
		["a default export", "export default 1;\n", "has a default export"],
		["a re-export", 'export { a } from "./a.ts";\n', 're-exports from "./a.ts"'],
		["a star re-export", 'export * from "./a.ts";\n', 're-exports from "./a.ts"'],
		[
			"top-level code",
			'import { x } from "y";\nx();\nexport const a = 1;\n',
			"has top-level code other than imports, declarations and exports (x ( ) …)",
		],
		[
			"a let",
			"let a = 1;\nexport { a };\n",
			"has top-level code other than imports, declarations and exports (let a = 1 …)",
		],
		[
			"an exported function",
			"export function a() {\n}\n",
			"exports function a ( ) { }, which is not a command definition",
		],
		[
			"a destructuring const",
			"const { a } = b;\nexport { a };\n",
			"has a top-level declaration other than a plain const (const { a } = b …)",
		],
		[
			"an exported function declaration",
			"function a() {\n}\nexport { a };\n",
			"exports a, which is not a const declared in it",
		],
		["an unterminated template", "const a = `x;\n", "its source could not be analysed"],
	])("keeps a module with %s eager", (_, js, reason) => {
		expect(commandModuleSource(js)).toEqual({ reason });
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

describe.skipIf(bun === null || node === null)("lazy command modules", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-lazy-commands-"));
	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));
	const settings = (cwd: string): BundleSettings => ({
		cwd,
		minify: false,
		lazy: true,
		envFiles: [],
		bunPlugins: [],
		external: [],
	});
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
	const command = (name: string, body = "") =>
		`import { defineCommand } from "@crustjs/core";\n${body}export const ${name} = defineCommand("${name}", { description: "Run ${name}" }, (c) => c.action(({ stdout }) => stdout("${name}")));\n`;

	it("keeps each command module that does not qualify eager, with its reason", async () => {
		const modules = {
			lazy: command("lazy"),
			self: `import { defineCommand } from "@crustjs/core";\nexport const self = defineCommand("self", {}, (c) => c.action(({ stdout }) => stdout(self.name)));\n`,
			helper: `${command("helper")}export function format() {\n}\n`,
			fallback: `import { defineCommand } from "@crustjs/core";\nexport default defineCommand("fallback", {}, (c) => c);\n`,
			dated: `import { defineCommand } from "@crustjs/core";\nexport const dated = defineCommand("dated", { description: "d", when: new Date(0) }, (c) => c);\n`,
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
			located: command("located", "const here = import.meta.url;\n"),
		};
		const files: Record<string, string> = {
			"polyfill.ts": "globalThis.polyfilled = true;\n",
			"tla.ts": "export const value = await Promise.resolve(1);\n",
			"cli.ts":
				Object.keys(modules)
					.map(
						(name) => `import ${name === "fallback" ? name : `{ ${name} }`} from "./${name}.ts";\n`,
					)
					.join("") +
				`export const ran = true;\nconsole.log([${Object.keys(modules).join(", ")}].length);\n`,
		};
		for (const [name, source] of Object.entries(modules)) {
			files[`${name}.ts`] = source;
		}
		const dir = project("reasons", files);
		const { modules: lazy, kept } = await discoverLazyCommands(
			"node",
			join(dir, "cli.ts"),
			settings(dir),
		);
		expect(Object.keys(lazy)).toEqual([join(dir, "lazy.ts")]);
		expect(lazy[join(dir, "lazy.ts")]).toEqual([
			{ exportName: "lazy", name: "lazy", meta: { description: "Run lazy" } },
		]);
		expect(kept).toEqual([
			"awaited.ts: reaches top-level await in tla.ts",
			"backed.ts: imports the entry",
			"cycleA.ts: is part of an import cycle through cycleB.ts",
			"cycleB.ts: is part of an import cycle through cycleA.ts",
			"dated.ts: its command metadata is not plain data",
			"effect.ts: has top-level code other than imports, declarations and exports (globalThis . effect = 1 …)",
			"fallback.ts: has a default export",
			"helper.ts: exports function format ( ) { }, which is not a command definition",
			"located.ts: reads import.meta, require or module, which differ in the module a stub loads",
			"self.ts: refers to its own export self besides declaring and exporting it",
			'side.ts: has a side-effect-only import of "./polyfill.ts"',
		]);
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
					crust: { runtime: "node", artifact: "package", lazy, precompute: false },
				}),
				"hello.ts": command("hello"),
				"cli.ts":
					'import { Crust } from "@crustjs/core";\nimport { hello } from "./hello.ts";\nawait new Crust("lazyapp", { description: "Lazy" }).add(hello).execute();\n',
			});
			const logged: Array<string> = [];
			await build({ cwd: dir, typecheck: false, validate, onLog: (text) => logged.push(text) });
			expect(
				logged.flatMap((text) => (text.includes("Lazy commands:") ? [text.trim()] : [])),
			).toEqual(line ? ["Lazy commands: 1 module(s) loaded on use: hello.ts"] : []);
			const bin = join(dir, ".crust", "root", "bin");
			const result = spawnSync(node!, [join(bin, "lazyapp.js"), "hello"], {
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" },
			});
			expect(result.stdout).toBe("hello\n");
		},
		60_000,
	);

	it("keeps definitions identical across importers and loads a command module when it is routed to", async () => {
		const dir = project("identity", {
			"heavy.ts":
				'if (process.env.LAZY_BOOM === "1") throw new Error("boom at load");\nglobalThis.loaded = [...(globalThis.loaded ?? []), "heavy"];\nexport const shout = (text: string) => text.toUpperCase();\n',
			"cmds/deploy.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { shout } from "../heavy.ts";\nexport const deploy = defineCommand("deploy", { description: "Deploy it", aliases: ["ship"] }, (c) => c.args({ name: "target", type: "string", required: true }).action(({ args, stdout }) => stdout(shout(args.target))));\n',
			"shared.ts":
				'import { defineCommand } from "@crustjs/core";\nimport { deploy } from "./cmds/deploy.ts";\nimport { deploy as again } from "./cmds/deploy";\nexport const check = defineCommand("check", { description: "Check identity" }, (c) => c.action(({ stdout }) => stdout(JSON.stringify({ same: deploy === again, app: deploy === globalThis.appDeploy, loaded: globalThis.loaded ?? [] }))));\n',
			"app.ts":
				'import { Crust, defineCommand } from "@crustjs/core";\nimport { deploy } from "./cmds/deploy.ts";\nimport { check } from "./shared.ts";\nglobalThis.appDeploy = deploy;\nconst group = defineCommand("group", { description: "A group" }, (c) => c.add(deploy));\nexport const app = new Crust("idapp", { description: "Identity" }).add(deploy).add(group).add(check);\n',
			"cli.ts":
				'import { app } from "./app.ts";\nif (process.argv[2] === "at") console.log(app.at(["group", "deploy"]).path.join(" "), JSON.stringify(globalThis.loaded ?? []));\nelse await app.execute();\n',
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
		const run = (bundle: string, args: Array<string>, env: Record<string, string> = {}) => {
			const result = spawnSync(node!, [bundle, ...args], {
				encoding: "utf8",
				timeout: 10_000,
				env: { ...process.env, ...env, NO_COLOR: "1" },
			});
			return { stdout: result.stdout, stderr: result.stderr, status: result.status };
		};
		for (const args of [
			["deploy", "x"],
			["ship", "x"],
			["group", "deploy", "y"],
			["--help"],
			["group", "--help"],
			["deploy", "--help"],
			["nope"],
		]) {
			expect(run(lazyBundle, args)).toEqual(run(eagerBundle, args));
		}
		// The tree, the app and a second importer hold the same stub; the command module (and the
		// heavy module it imports) loads only when a command needs it.
		expect(JSON.parse(run(lazyBundle, ["check"]).stdout)).toEqual({
			same: true,
			app: true,
			loaded: [],
		});
		expect(JSON.parse(run(eagerBundle, ["check"]).stdout)).toEqual({
			same: true,
			app: true,
			loaded: ["heavy"],
		});
		expect(run(lazyBundle, ["at"]).stdout).toBe('group deploy ["heavy"]\n');
		// A module that throws as it loads now throws when its command is routed to.
		const boom = { LAZY_BOOM: "1" };
		expect(run(lazyBundle, ["deploy", "x"], boom)).toMatchObject({ status: 1 });
		expect(run(lazyBundle, ["deploy", "x"], boom).stderr).toContain("boom at load");
		expect(run(lazyBundle, ["group", "--help"], boom)).toEqual(
			run(eagerBundle, ["group", "--help"]),
		);
		expect(run(eagerBundle, ["group", "--help"], boom).stderr).toContain("boom at load");
	}, 60_000);
});
