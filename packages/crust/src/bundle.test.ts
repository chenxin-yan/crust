import { spawnSync } from "node:child_process";
import {
	access,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	realpath,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { parseJsonText } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { defined, requireTool } from "../tests/helpers.ts";
import {
	createBunCompileArgs,
	execBuild,
	execScriptBuild,
	resolveBunPluginSource,
	withDefineEnvironment,
} from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import { BUN_TARGETS, hostTarget } from "./targets.ts";

const bunVersion = spawnSync(requireTool("bun"), ["--version"], {
	encoding: "utf8",
	timeout: 10_000,
}).stdout.trim();

/** Settings for building in `cwd`: unminified, without env files, constants, plugins, or externals unless overridden. */
const settings = (cwd: string, overrides: Partial<BundleSettings> = {}): BundleSettings => ({
	cwd,
	minify: false,
	envFiles: [],
	define: {},
	bunPlugins: [],
	external: [],
	...overrides,
});

describe("resolveBunPluginSource", () => {
	it("imports bare specifiers from the project and paths as file URLs", () => {
		const cwd = resolve("/projects/my cli");
		expect(resolveBunPluginSource("@opentui/solid/bun-plugin", cwd)).toBe(
			"@opentui/solid/bun-plugin",
		);
		expect(resolveBunPluginSource("./build/plugin.ts", cwd)).toBe(
			pathToFileURL(resolve(cwd, "build/plugin.ts")).href,
		);
		expect(resolveBunPluginSource("../shared/plugin.ts", cwd)).toBe(
			pathToFileURL(resolve(cwd, "../shared/plugin.ts")).href,
		);
		const absolute = resolve("/opt/plugins/plugin.ts");
		expect(resolveBunPluginSource(absolute, cwd)).toBe(pathToFileURL(absolute).href);
	});
});

async function leftoverDrivers(directory: string): Promise<Array<string>> {
	return (await readdir(directory)).filter((name) => name.startsWith(".crust-build-"));
}

describe.skipIf(hostTarget(BUN_TARGETS) === null)("execBuild with crust.bunPlugins", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	async function project(pluginSource: string): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), "crust-bun-plugin-test-"));
		tempDirs.push(directory);
		await writeFile(join(directory, "cli.ts"), 'console.log("hello");\n');
		await writeFile(join(directory, "plugin.ts"), pluginSource);
		return directory;
	}

	it("names the project directory, not the deleted driver, when a plugin cannot be imported", async () => {
		const directory = await project("");
		const error = await execBuild(
			join(directory, "cli.ts"),
			join(directory, "out"),
			defined(hostTarget(BUN_TARGETS), "a Bun target for this host"),
			settings(directory, { bunPlugins: ["./missing.ts"] }),
		).catch((error_: unknown) => error_);
		expect(error).toBeInstanceOf(Error);
		if (!(error instanceof Error)) {
			throw error;
		}
		expect(error.message).toContain(
			`crust.bunPlugins entry ./missing.ts could not be imported from ${await realpath(directory)}: Cannot find module '${join(await realpath(directory), "missing.ts")}'`,
		);
		expect(error.message).not.toContain(".crust-build-");
		expect(await leftoverDrivers(directory)).toEqual([]);
	});

	it("refuses a Node bundle with more than one output and removes the driver", async () => {
		const directory = await project('export default { name: "noop", setup() {} };\n');
		await writeFile(join(directory, "asset.bin"), "payload\n");
		await writeFile(
			join(directory, "cli.ts"),
			'import asset from "./asset.bin" with { type: "file" };\nconsole.log(asset);\n',
		);
		const outfile = join(directory, "out.js");
		await expect(
			execScriptBuild(
				"node",
				join(directory, "cli.ts"),
				outfile,
				settings(directory, { bunPlugins: ["./plugin.ts"] }),
			),
		).rejects.toThrow(
			/Build failed for .*out\.js:\nerror: cannot write multiple output files without an output directory/,
		);
		expect(await leftoverDrivers(directory)).toEqual([]);
		await expect(access(outfile)).rejects.toThrow("ENOENT");
	});

	it("rejects a module that does not default-export a plugin and removes the driver", async () => {
		const directory = await project(
			"export default function createPlugin() { return { name: 'factory', setup() {} }; }\n",
		);
		await expect(
			execBuild(
				join(directory, "cli.ts"),
				join(directory, "out"),
				defined(hostTarget(BUN_TARGETS), "a Bun target for this host"),
				settings(directory, { bunPlugins: ["./plugin.ts"] }),
			),
		).rejects.toThrow(
			"crust.bunPlugins entry ./plugin.ts must default-export a Bun bundler plugin ({ name, setup }). Wrap a plugin factory in a module that default-exports the created plugin.",
		);
		expect(await leftoverDrivers(directory)).toEqual([]);
	});

	it("fails with diagnostics when a plugin throws and removes the driver", async () => {
		const directory = await project(
			'export default { name: "broken", setup() { throw new Error("plugin exploded"); } };\n',
		);
		const outfile = join(directory, "out");
		await expect(
			execBuild(
				join(directory, "cli.ts"),
				outfile,
				defined(hostTarget(BUN_TARGETS), "a Bun target for this host"),
				settings(directory, { bunPlugins: ["./plugin.ts"] }),
			),
		).rejects.toThrow(/Build failed for .*out[\s\S]*plugin exploded/);
		expect(await leftoverDrivers(directory)).toEqual([]);
		await expect(access(outfile)).rejects.toThrow("ENOENT");
	});
});

// PUBLIC_PINNED exists only in the pinned runner's environment, so its
// inlined value proves the bundle was built by that runner.
const pinnedRunner = () => ({
	command: requireTool("bun"),
	env: { ...process.env, PUBLIC_PINNED: "pinned-runner" },
});

function runBundle(outfile: string): JsonValue {
	const run = spawnSync(requireTool("bun"), [outfile], {
		env: { PATH: process.env.PATH },
		encoding: "utf8",
		timeout: 10_000,
	});
	expect(run.stderr).toBe("");
	expect(run.status).toBe(0);
	return parseJsonText(run.stdout);
}

/** An entry that prints what it sees of the build: the runtime, PUBLIC_* values and the marker. */
const report = (extra = "") =>
	`console.log(JSON.stringify({ bun: typeof Bun === "undefined" ? null : Bun.version, fromFile: process.env.PUBLIC_FROM_FILE ?? null, pinned: process.env.PUBLIC_PINNED ?? null, secret: process.env.BUILD_SECRET ?? null, marker: typeof __CRUST_BUILT__ !== "undefined"${extra} }));\n`;

describe("execScriptBuild for Bun", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	async function project(): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), "crust-bun-package-test-"));
		tempDirs.push(directory);
		await writeFile(
			join(directory, ".env.build"),
			"PUBLIC_FROM_FILE=public\nBUILD_SECRET=secret\n",
		);
		await writeFile(
			join(directory, "plugin.ts"),
			`export default { name: "greeting", setup(build) {
	build.onResolve({ filter: /^virtual:greeting$/ }, () => ({ path: "greeting", namespace: "greeting" }));
	build.onLoad({ filter: /.*/, namespace: "greeting" }, () => ({ contents: 'export default "from plugin";', loader: "js" }));
} };
`,
		);
		return directory;
	}

	it("bundles Bun-targeted ESM behind a bun shebang with PUBLIC_* values and the build marker", async () => {
		const directory = await project();
		await writeFile(join(directory, "cli.ts"), `#!/usr/bin/env node\n${report()}`);
		const outfile = join(directory, "out", "cli.js");
		await execScriptBuild(
			"bun",
			join(directory, "cli.ts"),
			outfile,
			settings(directory, { envFiles: [join(directory, ".env.build")] }),
			pinnedRunner(),
		);

		const output = await readFile(outfile, "utf8");
		expect(output.startsWith("#!/usr/bin/env bun\n// @bun\n")).toBe(true);
		expect(output).not.toContain("#!/usr/bin/env node");
		expect(output).not.toContain('"secret"');
		// Windows records no execute permission.
		expect((await stat(outfile)).mode & 0o111).toBe(process.platform === "win32" ? 0 : 0o111);
		expect(runBundle(outfile)).toEqual({
			bun: bunVersion,
			fromFile: "public",
			pinned: "pinned-runner",
			secret: null,
			marker: true,
		});
	});

	it("runs crust.bunPlugins through the pinned runner and keeps the same contract", async () => {
		const directory = await project();
		await writeFile(
			join(directory, "cli.ts"),
			`import greeting from "virtual:greeting";\n${report(", greeting")}`,
		);
		const outfile = join(directory, "cli.js");
		await execScriptBuild(
			"bun",
			join(directory, "cli.ts"),
			outfile,
			settings(directory, {
				minify: true,
				envFiles: [join(directory, ".env.build")],
				bunPlugins: ["./plugin.ts"],
			}),
			pinnedRunner(),
		);

		const output = await readFile(outfile, "utf8");
		expect(output.startsWith("#!/usr/bin/env bun\n// @bun\n")).toBe(true);
		expect(output).not.toContain('"secret"');
		expect(runBundle(outfile)).toEqual({
			bun: bunVersion,
			fromFile: "public",
			pinned: "pinned-runner",
			secret: null,
			marker: true,
			greeting: "from plugin",
		});
		expect((await readdir(directory)).filter((name) => name.startsWith(".crust-build-"))).toEqual(
			[],
		);
	});
});

describe("execScriptBuild for Node", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	// create-crust scaffolds the bun shebang for runtime bun; Bun honors it over --target node.
	// The entry is a symlink into src/ and cycle.ts imports back from it: stripping the
	// shebang must keep the entry's module identity and real resolution directory.
	for (const bunPlugins of [[], ["./plugin.ts"]]) {
		for (const shebang of ["#!/usr/bin/env bun", "#!/usr/bin/env node"]) {
			const path = bunPlugins.length > 0 ? "with crust.bunPlugins" : "without crust.bunPlugins";
			it(`bundles a "${shebang}" entry as Node code ${path}`, async () => {
				const directory = await mkdtemp(join(tmpdir(), "crust-node-package-test-"));
				tempDirs.push(directory);
				await mkdir(join(directory, "src"));
				await writeFile(
					join(directory, "plugin.ts"),
					'export default { name: "noop", setup() {} };\n',
				);
				await writeFile(join(directory, "src", "lib.ts"), 'export const from = "lib";\n');
				await writeFile(
					join(directory, "src", "cycle.ts"),
					'import { get } from "./cli.ts";\nconsole.log(get());\n',
				);
				await writeFile(
					join(directory, "src", "cli.ts"),
					`${shebang}\nimport "./cycle.ts";\nimport { from } from "./lib.ts";\nconsole.log("initialize");\nif (import.meta.main) console.log(\`main \${from}\`);\nexport function get() { return 1; }\n`,
				);
				// Windows symlinks need a privilege CI may lack; the identity check still applies.
				const entry =
					process.platform === "win32"
						? join(directory, "src", "cli.ts")
						: join(directory, "cli.ts");
				if (process.platform !== "win32") {
					await symlink(join("src", "cli.ts"), entry);
				}
				const outfile = join(directory, "out", "cli.js");
				await execScriptBuild("node", entry, outfile, settings(directory, { bunPlugins }));

				const output = await readFile(outfile, "utf8");
				expect(output.startsWith("#!/usr/bin/env node\n")).toBe(true);
				expect(output).not.toContain("// @bun");
				const leftovers = (await readdir(directory)).filter((name) => name.startsWith("."));
				expect(leftovers).toEqual([]);
				expect((await readdir(join(directory, "src"))).toSorted()).toEqual([
					"cli.ts",
					"cycle.ts",
					"lib.ts",
				]);
				const node = which("node");
				if (node === null) {
					return;
				}
				const run = spawnSync(node, [outfile], { encoding: "utf8", timeout: 10_000 });
				expect(run.stderr).toBe("");
				expect(run.stdout).toBe("1\ninitialize\nmain lib\n");
			});
		}
	}

	// A project onLoad that returns the entry runs instead of the one that blanks the shebang.
	it("says how to fix an entry a crust.bunPlugins onLoad returns with its bun shebang", async () => {
		const directory = await mkdtemp(join(tmpdir(), "crust-node-package-test-"));
		tempDirs.push(directory);
		await writeFile(
			join(directory, "plugin.ts"),
			'export default { name: "load-ts", setup(build) { build.onLoad({ filter: /\\.ts$/ }, async ({ path, loader }) => ({ contents: await Bun.file(path).text(), loader })); } };\n',
		);
		const entry = join(directory, "cli.ts");
		await writeFile(entry, "#!/usr/bin/env bun\nif (import.meta.main) console.log(1);\n");

		await expect(
			execScriptBuild(
				"node",
				entry,
				join(directory, "out", "cli.js"),
				settings(directory, { bunPlugins: ["./plugin.ts"] }),
			),
		).rejects.toThrow(
			`Remove that line from ${entry}, or from what a crust.bunPlugins onLoad hook`,
		);
	});
});

describe("execScriptBuild with crust.external", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	// Each dependency's source holds a marker string that appears in the bundle only if it was inlined.
	async function project(): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), "crust-external-test-"));
		tempDirs.push(directory);
		const esm = join(directory, "node_modules", "fake-esm");
		const cjs = join(directory, "node_modules", "fake-cjs");
		await mkdir(esm, { recursive: true });
		await mkdir(cjs, { recursive: true });
		await writeFile(
			join(esm, "package.json"),
			JSON.stringify({
				name: "fake-esm",
				version: "1.0.0",
				type: "module",
				exports: { ".": "./index.js", "./sub": "./sub.js" },
			}),
		);
		await writeFile(join(esm, "index.js"), 'export const greeting = "esm-marker";\n');
		await writeFile(join(esm, "sub.js"), 'export default "sub-marker";\n');
		await writeFile(
			join(cjs, "package.json"),
			JSON.stringify({ name: "fake-cjs", version: "1.0.0", main: "index.js" }),
		);
		await writeFile(join(cjs, "index.js"), 'module.exports = { value: "cjs-marker" };\n');
		await writeFile(join(directory, "plugin.ts"), 'export default { name: "noop", setup() {} };\n');
		await writeFile(
			join(directory, "cli.ts"),
			'import { greeting } from "fake-esm";\nimport sub from "fake-esm/sub";\nconst cjs = require("fake-cjs");\nconsole.log(JSON.stringify({ greeting, sub, cjs: cjs.value }));\n',
		);
		return directory;
	}

	for (const bunPlugins of [[], ["./plugin.ts"]]) {
		const path = bunPlugins.length > 0 ? "the Bun.build driver" : "bun build";
		it(`keeps externals and their subpaths out of a node bundle built by ${path}`, async () => {
			const directory = await project();
			const outfile = join(directory, "out", "cli.js");
			await execScriptBuild(
				"node",
				join(directory, "cli.ts"),
				outfile,
				// fake-unused is never imported: an external need not be.
				settings(directory, { bunPlugins, external: ["fake-esm", "fake-cjs", "fake-unused"] }),
			);

			const output = await readFile(outfile, "utf8");
			expect(output).toContain('from "fake-esm"');
			expect(output).toContain('from "fake-esm/sub"');
			expect(output).toContain('require("fake-cjs")');
			for (const marker of ["esm-marker", "sub-marker", "cjs-marker"]) {
				expect(output).not.toContain(marker);
			}
			const node = which("node");
			if (node === null) {
				return;
			}
			const run = spawnSync(node, [outfile], {
				cwd: directory,
				env: { PATH: process.env.PATH },
				encoding: "utf8",
				timeout: 10_000,
			});
			expect(run.stderr).toBe("");
			expect(JSON.parse(run.stdout)).toEqual({
				greeting: "esm-marker",
				sub: "sub-marker",
				cjs: "cjs-marker",
			});
		});

		it.skipIf(which("node") === null)(
			`keeps an external an import()ed module imports with import() lazy in one node bundle built by ${path}`,
			async () => {
				const directory = await project();
				await writeFile(
					join(directory, "cli.ts"),
					'if (process.argv[2] === "lazy") console.log(await (await import("./lazy.ts")).greeting());\nelse console.log("default");\n',
				);
				await writeFile(
					join(directory, "lazy.ts"),
					'export const greeting = async () => (await import("fake-esm")).greeting;\n',
				);
				// Outside the project, so no node_modules resolves the external.
				const installed = await mkdtemp(join(tmpdir(), "crust-external-installed-"));
				tempDirs.push(installed);
				const outfile = join(installed, "bin", "cli.js");
				await execScriptBuild(
					"node",
					join(directory, "cli.ts"),
					outfile,
					settings(directory, { bunPlugins, external: ["fake-esm"] }),
				);
				expect(await readdir(join(installed, "bin"))).toEqual(["cli.js"]);
				const run = (command?: string) =>
					spawnSync(requireTool("node"), [outfile, ...(command ? [command] : [])], {
						env: { PATH: process.env.PATH },
						encoding: "utf8",
						timeout: 10_000,
					});
				expect(run()).toMatchObject({ status: 0, stdout: "default\n", stderr: "" });
				expect(run("lazy").stderr).toContain("ERR_MODULE_NOT_FOUND");
				await symlink(join(directory, "node_modules"), join(installed, "node_modules"), "junction");
				expect(run("lazy")).toMatchObject({ status: 0, stdout: "esm-marker\n" });
			},
		);

		it(`refuses an external only an import()ed or require()d module imports statically, built by ${path}`, async () => {
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				'console.log(process.argv[2] ? (await import("./lazy.ts")).greeting : require("./required.ts").value);\n',
			);
			await writeFile(join(directory, "lazy.ts"), 'export { greeting } from "fake-esm";\n');
			await writeFile(join(directory, "required.ts"), 'export { value } from "fake-cjs";\n');
			const outfile = join(directory, "out", "cli.js");
			const build = (external: Array<string>) =>
				execScriptBuild(
					"node",
					join(directory, "cli.ts"),
					outfile,
					settings(directory, { bunPlugins, external }),
				);
			await expect(build(["fake-esm"])).rejects.toThrow(
				/^Build failed for .*cli\.js: lazy\.ts imports fake-esm with a static import, and the entry reaches lazy\.ts only through import\(\) or require\(\)\. The bundle is one file, which would load fake-esm at start-up for every command\.\n {2}In lazy\.ts, load it where it is used with await import\("fake-esm"\), which behaves the same from source\.$/,
			);
			await expect(build(["fake-cjs"])).rejects.toThrow(
				"required.ts imports fake-cjs with a static import",
			);
			// A static import from the entry loads it at start-up from source too.
			await writeFile(
				join(directory, "cli.ts"),
				`import "fake-esm";\n${await readFile(join(directory, "cli.ts"), "utf8")}`,
			);
			await build(["fake-esm"]);
			expect(await readdir(join(directory, "out"))).toEqual(["cli.js"]);
		});

		it(`counts an import Bun erases as no import, built by ${path}`, async () => {
			const directory = await project();
			const outfile = join(directory, "out", "cli.js");
			const build = () =>
				execScriptBuild(
					"node",
					join(directory, "cli.ts"),
					outfile,
					settings(directory, { bunPlugins, external: ["fake-esm"] }),
				);
			// The entry's import of a type does not load fake-esm at start-up.
			await writeFile(
				join(directory, "cli.ts"),
				'import { Options } from "fake-esm";\nconst options: Options = {};\nconsole.log(process.argv[2] ? (await import("./lazy.ts")).greeting : options);\n',
			);
			await writeFile(join(directory, "lazy.ts"), 'export { greeting } from "fake-esm";\n');
			await expect(build()).rejects.toThrow("lazy.ts imports fake-esm with a static import");
			// Nor does a lazily loaded module's.
			await writeFile(
				join(directory, "cli.ts"),
				'console.log(process.argv[2] ? (await import("./lazy.ts")).greeting : "default");\n',
			);
			await writeFile(
				join(directory, "lazy.ts"),
				'import { Options } from "fake-esm";\nexport const greeting: Options = "lazy";\n',
			);
			await build();
			expect(await readFile(outfile, "utf8")).not.toContain("fake-esm");
		});
	}

	// A Node entry that loads a Bun-only adapter on Bun alone.
	it.skipIf(which("node") === null)(
		"refuses a module only an import()ed module imports that the target runtime lacks",
		async () => {
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				'#!/usr/bin/env node\nif (process.versions.bun) console.log(await (await import("./adapter.ts")).open());\nelse console.log("node");\n',
			);
			await writeFile(
				join(directory, "adapter.ts"),
				'import { Database } from "bun:sqlite";\nexport const open = async () => typeof Database;\n',
			);
			const outfile = join(directory, "out", "cli.js");
			const build = (target: "bun" | "node") =>
				execScriptBuild(target, join(directory, "cli.ts"), outfile, settings(directory));
			await expect(build("node")).rejects.toThrow(
				'adapter.ts imports bun:sqlite with a static import, and the entry reaches adapter.ts only through import() or require(). The bundle is one file, which would load bun:sqlite at start-up for every command.\n  In adapter.ts, load it where it is used with await import("bun:sqlite")',
			);
			// Bun provides it.
			await build("bun");
			await writeFile(
				join(directory, "adapter.ts"),
				'export const open = async () => typeof (await import("bun:sqlite")).Database;\n',
			);
			await build("node");
			const run = (runtime: string) =>
				spawnSync(runtime, [outfile], { encoding: "utf8", timeout: 10_000 });
			expect(run(requireTool("node"))).toMatchObject({ status: 0, stdout: "node\n", stderr: "" });
			expect(run(requireTool("bun"))).toMatchObject({
				status: 0,
				stdout: "function\n",
				stderr: "",
			});
		},
	);

	// Bun's are those the building Bun loads as built-ins; Node's are those Node 24.0.0 lists.
	it.each([
		{ target: "bun", specifier: "node:sea" },
		// Bun's isBuiltin says yes; no such module loads.
		{ target: "bun", specifier: "node:ws" },
		{ target: "node", specifier: "node:ffi" },
		{ target: "node", specifier: "node:nope" },
		{ target: "node", specifier: "_stream_readable" },
	] as const)(
		"refuses a $target bundle that would load $specifier, which the runtime lacks, at start-up",
		async ({ target, specifier }) => {
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				'console.log(process.argv[2] ? await (await import("./adapter.ts")).open() : "default");\n',
			);
			await writeFile(
				join(directory, "adapter.ts"),
				`import * as adapter from "${specifier}";\nexport const open = async () => typeof adapter;\n`,
			);
			const source = spawnSync(requireTool(target), [join(directory, "cli.ts")], {
				encoding: "utf8",
				timeout: 10_000,
			});
			expect(source).toMatchObject({ status: 0, stdout: "default\n" });
			await expect(
				execScriptBuild(
					target,
					join(directory, "cli.ts"),
					join(directory, "out", "cli.js"),
					settings(directory),
				),
			).rejects.toThrow(`adapter.ts imports ${specifier} with a static import`);
		},
	);

	it.each([
		{ target: "bun", specifier: "ws" },
		{ target: "bun", specifier: "undici" },
		{ target: "bun", specifier: "bun:jsc" },
		// Bun loads it but leaves it out of builtinModules.
		{ target: "bun", specifier: "node:test" },
		{ target: "node", specifier: "node:sea" },
		{ target: "node", specifier: "node:test" },
	] as const)(
		"builds a $target bundle that loads $specifier, which the runtime provides, at start-up",
		async ({ target, specifier }) => {
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				'console.log(process.argv[2] ? await (await import("./adapter.ts")).open() : "default");\n',
			);
			await writeFile(
				join(directory, "adapter.ts"),
				`import * as adapter from "${specifier}";\nexport const open = async () => typeof adapter;\n`,
			);
			const outfile = join(directory, "out", "cli.js");
			await execScriptBuild(target, join(directory, "cli.ts"), outfile, settings(directory));
			for (const [argv, stdout] of [
				[[], "default\n"],
				[["lazy"], "object\n"],
			] as const) {
				const run = spawnSync(requireTool(target), [outfile, ...argv], {
					encoding: "utf8",
					timeout: 10_000,
				});
				expect(run).toMatchObject({ status: 0, stdout });
			}
		},
	);

	it("asks the building Bun for its built-ins past a bunfig.toml preload that prints", async () => {
		const directory = await project();
		await writeFile(join(directory, "bunfig.toml"), 'preload = ["./init.ts"]\n');
		await writeFile(
			join(directory, "init.ts"),
			'console.log("init");\nprocess.on("exit", () => console.log("exit"));\n',
		);
		await writeFile(
			join(directory, "cli.ts"),
			'console.log(process.argv[2] ? await (await import("./adapter.ts")).open() : "default");\n',
		);
		await writeFile(
			join(directory, "adapter.ts"),
			'import * as fs from "node:fs";\nexport const open = async () => typeof fs;\n',
		);
		const outfile = join(directory, "out", "cli.js");
		await execScriptBuild("bun", join(directory, "cli.ts"), outfile, settings(directory));
		const run = spawnSync(requireTool("bun"), [outfile, "lazy"], {
			cwd: tmpdir(),
			encoding: "utf8",
			timeout: 10_000,
		});
		expect(run).toMatchObject({ status: 0, stdout: "object\n" });
	});

	// An import()ed module and the entry share shared.ts, which reads what setup.ts sets.
	// A split bundle ran shared.ts in a chunk before the entry's setup.ts.
	it.each(["node", "bun"] as const)(
		"runs a %s bundle's modules in source order",
		async (target) => {
			const runtime = which(target);
			if (runtime === null) {
				return;
			}
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				'import "./setup.ts";\nimport { value } from "./shared.ts";\nconsole.log(process.argv[2] ? (await import("./lazy.ts")).value : value);\n',
			);
			await writeFile(join(directory, "setup.ts"), 'globalThis.config = { message: "ready" };\n');
			await writeFile(
				join(directory, "shared.ts"),
				"export const value = globalThis.config.message;\n",
			);
			await writeFile(join(directory, "lazy.ts"), 'export { value } from "./shared.ts";\n');
			const outfile = join(directory, "out", "cli.js");
			await execScriptBuild(
				target,
				join(directory, "cli.ts"),
				outfile,
				settings(directory, { external: ["fake-esm"] }),
			);
			for (const argv of [[], ["lazy"]]) {
				const run = spawnSync(runtime, [outfile, ...argv], { encoding: "utf8", timeout: 10_000 });
				expect(run).toMatchObject({ status: 0, stdout: "ready\n", stderr: "" });
			}
		},
	);
});

describe("define", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	const host = hostTarget(BUN_TARGETS);
	const runtimes = { bun: which("bun"), node: which("node"), binary: null };
	for (const bunPlugins of [[], ["./plugin.ts"]]) {
		const path = bunPlugins.length > 0 ? "the Bun.build driver" : "bun build";
		for (const kind of ["bun", "node", "binary"] as const) {
			it.skipIf(kind === "binary" ? host === null : runtimes[kind] === null)(
				`inlines constants beside the build marker in a ${kind} bundle built by ${path}`,
				async () => {
					const directory = await mkdtemp(join(tmpdir(), "crust-define-test-"));
					tempDirs.push(directory);
					await writeFile(
						join(directory, "plugin.ts"),
						'export default { name: "noop", setup() {} };\n',
					);
					const entry = join(directory, "cli.ts");
					await writeFile(
						entry,
						'declare const __DEBUG__: boolean;\ndeclare const $none: null;\nconsole.log(JSON.stringify({ release: process.env.APP_RELEASE ?? "dev", label: process.env.PUBLIC_LABEL ?? null, count: import.meta.env.COUNT, debug: __DEBUG__, none: $none, unset: process.env.APP_UNSET ?? "fallback", marker: typeof __CRUST_BUILT__ !== "undefined" }));\n',
					);
					// An env file's `$NAME` expands from the constant over the build environment, as it does while the entry is prepared.
					await writeFile(join(directory, "build.env"), "PUBLIC_LABEL=v$APP_RELEASE\n");
					const outfile = join(directory, "out", kind === "binary" ? "cli" : "cli.js");
					const built = settings(directory, {
						bunPlugins,
						envFiles: [join(directory, "build.env")],
						define: {
							"process.env.APP_RELEASE": '"1.2.3"',
							"import.meta.env.COUNT": "3",
							__DEBUG__: "false",
							$none: "null",
						},
					});
					const runner = {
						command: requireTool("bun"),
						env: { ...process.env, APP_RELEASE: "from-environment" },
					};
					if (kind === "binary") {
						await execBuild(
							entry,
							outfile,
							defined(host, "a Bun target for this host"),
							built,
							runner,
						);
					} else {
						await execScriptBuild(kind, entry, outfile, built, runner);
					}

					// The run-time environment cannot change a constant.
					const run = spawnSync(runtimes[kind] ?? outfile, kind === "binary" ? [] : [outfile], {
						env: { PATH: process.env.PATH, APP_RELEASE: "run-time" },
						encoding: "utf8",
						timeout: 10_000,
					});
					expect(run).toMatchObject({ status: 0, stderr: "" });
					expect(JSON.parse(run.stdout)).toEqual({
						release: "1.2.3",
						label: "v1.2.3",
						count: 3,
						debug: false,
						none: null,
						unset: "fallback",
						marker: true,
					});
				},
				30_000,
			);
		}
	}

	it("folds Windows variable names case-insensitively and preserves BUN_BE_BUN=1", () => {
		expect(
			withDefineEnvironment(
				{ app_release: "old", KEEP: "1" },
				{ "process.env.APP_RELEASE": '"1.2.3"', __DEBUG__: "false" },
				"win32",
			),
		).toEqual({ KEEP: "1", APP_RELEASE: "1.2.3" });

		expect(
			withDefineEnvironment(
				{ app_release: "old", KEEP: "1" },
				{ "process.env.APP_RELEASE": '"1.2.3"' },
				"linux",
			),
		).toEqual({ app_release: "old", KEEP: "1", APP_RELEASE: "1.2.3" });

		expect(
			withDefineEnvironment({ BUN_BE_BUN: "1" }, { "process.env.BUN_BE_BUN": '"0"' }, "linux"),
		).toEqual({ BUN_BE_BUN: "1" });
		expect(
			withDefineEnvironment({ BUN_BE_BUN: "1" }, { "process.env.bun_be_bun": '"0"' }, "win32"),
		).toEqual({ BUN_BE_BUN: "1" });
	});
});

const compileArgs = (bytecode?: boolean) =>
	createBunCompileArgs("/cli.ts", "/out", "bun-linux-x64", {
		minify: false,
		envFiles: [],
		define: {},
		bytecode: bytecode ?? false,
	});

describe("createBunCompileArgs", () => {
	it("adds ESM bytecode only when asked", () => {
		// ESM: bytecode otherwise defaults to CommonJS, which rejects top-level await.
		expect(compileArgs(true)).toEqual(expect.arrayContaining(["--bytecode", "--format=esm"]));
		expect(compileArgs()).not.toContain("--bytecode");
		expect(compileArgs(false)).not.toContain("--bytecode");
	});
});
