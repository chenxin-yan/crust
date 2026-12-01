import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { BundleSettings } from "./bundle.ts";
import { resolveBunBuildRunner } from "./compilers.ts";
import { featureDefines } from "./feature-defines.ts";

const defines = (structured: 0 | 1, contexts: 0 | 1, stdin: 0 | 1) => ({
	"process.env.CRUST_INTERNAL_NO_STRUCTURED_INPUT": `"${structured}"`,
	"process.env.CRUST_INTERNAL_NO_CONTEXTS": `"${contexts}"`,
	"process.env.CRUST_INTERNAL_NO_STDIN": `"${stdin}"`,
});

describe("featureDefines", () => {
	let cwd: string;
	beforeEach(async () => {
		cwd = await mkdtemp(join(tmpdir(), "crust-features-test-"));
	});
	afterEach(async () => {
		await rm(cwd, { recursive: true, force: true });
	});

	// Core is named as a package, as an application names it: the scan leaves it out by that name.
	const scan = async (
		body: string,
		settings: Partial<BundleSettings & { prune: boolean }> = {},
		head = "",
	) => {
		const entry = join(cwd, "cli.ts");
		await writeFile(
			entry,
			`${head}import { Crust, defineExtension } from "@crustjs/core";\n` +
				`const app = new Crust("x").action(({ args }) => console.log([1].at(-1), args));\n${body}\n`,
		);
		return await featureDefines(
			"node",
			entry,
			{ cwd, minify: true, envFiles: [], bunPlugins: [], external: [], prune: true, ...settings },
			resolveBunBuildRunner(),
		);
	};

	it("leaves every feature out when nothing outside Core names its APIs", async () => {
		const result = await scan("await app.execute();");
		expect(result.defines).toEqual(defines(1, 1, 1));
		expect(result.note).toBe("structured input, Contexts, stdin left out (no use found)");
	});

	it.each([
		["typed run()", "await app.run([]);", ".run"],
		["a bound handle", "app.at([]);", ".at("],
		["a computed key", 'await app["run"]([]);', '"run"'],
		["Reflect.get", 'await Reflect.get(app, "run").call(app, []);', '"run"'],
		["a destructured method", "const { run } = app;\nawait run.call(app, []);", "{ run }"],
		[
			"a destructured defaults hook",
			'const { defaults } = defineExtension("x");\napp.extend(defaults(() => ({})));',
			"defaults",
		],
	])("keeps structured input for %s", async (_label, body, found) => {
		const result = await scan(`${body}\nawait app.execute();`);
		expect(result.defines).toEqual(defines(0, 1, 1));
		expect(result.note).toContain(`structured input kept (cli.ts uses ${JSON.stringify(found)})`);
	});

	it.each([
		["Contexts", "app.provide;", defines(1, 0, 1), '"provide"'],
		["Contexts", "const { use } = app;\nuse;", defines(1, 0, 1), '"{ use }"'],
		["stdin", "await app.execute({ io: { stdin: [] } });", defines(1, 1, 0), '"stdin"'],
	])("keeps %s when named", async (feature, body, expected, found) => {
		const result = await scan(`${body}\nawait app.execute();`);
		expect(result.defines).toEqual(expected);
		expect(result.note).toContain(`${feature} kept (cli.ts uses ${found})`);
	});

	it("searches the whole text: a line that looks like a module of Core hides nothing", async () => {
		const result = await scan(
			"console.log(String.raw`\n// node_modules/@crustjs/core/dist/index.js\n`);\n" +
				"await app.execute({ io: { stdin: [] } });",
		);
		expect(result.defines).toEqual(defines(1, 1, 0));
	});

	it("keeps every feature where the scan would not see what the compiler does", async () => {
		const body = "await app.execute();";
		const kept = [
			await scan(body, { prune: false }),
			await scan(body, { bunPlugins: ["./plugin.ts"] }),
			await scan(body, { external: ["left-pad"] }),
			// Bun bundles this entry for Bun until the real build strips the line.
			await scan(body, {}, "#!/usr/bin/env bun\n"),
			await scan("import './missing.ts';"),
		];
		expect(kept.map((result) => result.defines)).toEqual(kept.map(() => defines(0, 0, 0)));
		expect(kept.map((result) => result.note.replace(/: .*\)$/, ")"))).toEqual([
			"all kept (crust.prune is false)",
			"all kept (crust.bunPlugins or crust.external is set)",
			"all kept (crust.bunPlugins or crust.external is set)",
			"all kept (the entry has a bun shebang)",
			"all kept (the scan bundle failed)",
		]);
	});

	// Code the scan never reads, such as a handler shipped with `crust.include`.
	it.each([
		["import() of a computed path", "await import(process.argv[2] ?? '');"],
		["import() of a path that starts with a literal", 'await import("file://" + process.argv[2]);'],
		["require() of a computed path", "require(process.argv[2] ?? '');"],
		[
			"a loader from createRequire()",
			'import { createRequire } from "node:module";\nconst load = createRequire(import.meta.url);\nload(process.argv[2] ?? "");',
		],
		[
			"a loader from createRequire() imported under another name, beside a bundled require()",
			'import { createRequire as makeLoader } from "node:module";\nrequire("node:fs");\nconst load = makeLoader(import.meta.url);\nload(process.argv[2] ?? "");',
		],
	])("keeps every feature for %s", async (_label, body) => {
		const result = await scan(`${body}\nawait app.execute();`);
		expect(result).toEqual({
			defines: defines(0, 0, 0),
			note: "all kept (a module is loaded by a computed path)",
		});
	});

	it("still leaves features out beside an import() or require() of a literal", async () => {
		const result = await scan(
			'const { existsSync } = require("node:fs");\nexistsSync(".");\nawait import("node:os");\nawait app.execute();',
		);
		expect(result.defines).toEqual(defines(1, 1, 1));
	});
});
