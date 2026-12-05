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

import { which } from "@crustjs/utils/process";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
	createBunCompileArgs,
	execBuild,
	execScriptBuild,
	resolveBunPluginSource,
} from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import { BUN_TARGETS, hostTarget } from "./targets.ts";

const bunVersion = spawnSync(which("bun")!, ["--version"], {
	encoding: "utf8",
	timeout: 10_000,
}).stdout.trim();

/** Settings for building in `cwd`: unminified, lazy, without env files, plugins, or externals unless overridden. */
const settings = (cwd: string, overrides: Partial<BundleSettings> = {}): BundleSettings => ({
	cwd,
	minify: false,
	lazy: true,
	envFiles: [],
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

	async function leftoverDrivers(directory: string): Promise<Array<string>> {
		return (await readdir(directory)).filter((name) => name.startsWith(".crust-build-"));
	}

	it("names the project directory, not the deleted driver, when a plugin cannot be imported", async () => {
		const directory = await project("");
		const error = await execBuild(
			join(directory, "cli.ts"),
			join(directory, "out"),
			hostTarget(BUN_TARGETS)!,
			settings(directory, { bunPlugins: ["./missing.ts"] }),
		).catch((error_: unknown) => error_);
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain(
			`crust.bunPlugins entry ./missing.ts could not be imported from ${await realpath(directory)}: Cannot find module '${join(await realpath(directory), "missing.ts")}'`,
		);
		expect((error as Error).message).not.toContain(".crust-build-");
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
				hostTarget(BUN_TARGETS)!,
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
				hostTarget(BUN_TARGETS)!,
				settings(directory, { bunPlugins: ["./plugin.ts"] }),
			),
		).rejects.toThrow(/Build failed for .*out[\s\S]*plugin exploded/);
		expect(await leftoverDrivers(directory)).toEqual([]);
		await expect(access(outfile)).rejects.toThrow("ENOENT");
	});
});

describe.skipIf(hostTarget(BUN_TARGETS) === null)("execBuild", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	// Unsplit, Bun inlines the module and gives it the executable's URL; a chunk has its own.
	// shared.ts, imported by both, goes to a chunk loaded at start-up, which is not counted.
	it.each([
		{ lazy: true, bunPlugins: [], expected: "chunk" },
		{ lazy: true, bunPlugins: ["./plugin.ts"], expected: "chunk" },
		{ lazy: false, bunPlugins: [], expected: "inlined" },
		{ lazy: false, bunPlugins: ["./plugin.ts"], expected: "inlined" },
	])(
		"compiles an import()ed module into a chunk only when lazy (lazy: $lazy, bunPlugins: $bunPlugins)",
		async ({ lazy, bunPlugins, expected }) => {
			const directory = await mkdtemp(join(tmpdir(), "crust-bun-split-test-"));
			tempDirs.push(directory);
			await writeFile(
				join(directory, "cli.ts"),
				'import { name } from "./shared.ts";\nconst lazy = await import("./lazy.ts");\nconsole.log(lazy.url === import.meta.url ? "inlined" : "chunk", name === lazy.name);\n',
			);
			await writeFile(
				join(directory, "lazy.ts"),
				'export { name } from "./shared.ts";\nexport const url = import.meta.url;\n',
			);
			await writeFile(join(directory, "shared.ts"), 'export const name = "shared";\n');
			await writeFile(
				join(directory, "plugin.ts"),
				'export default { name: "noop", setup() {} };\n',
			);
			const outfile = join(directory, "out");
			const chunks = await execBuild(
				join(directory, "cli.ts"),
				outfile,
				hostTarget(BUN_TARGETS)!,
				settings(directory, { lazy, bunPlugins, bytecode: true }),
			);
			expect(chunks).toBe(lazy ? 1 : 0);
			const result = spawnSync(outfile, [], { encoding: "utf8", timeout: 30_000 });
			expect(result.stdout).toBe(`${expected} true\n`);
			// The metafile that counted the chunks is not left beside the executable.
			expect((await readdir(directory)).toSorted()).toEqual([
				"cli.ts",
				"lazy.ts",
				"out",
				"plugin.ts",
				"shared.ts",
			]);
		},
	);

	it("names the lazy opt-out when a split compile fails", async () => {
		const directory = await mkdtemp(join(tmpdir(), "crust-bun-split-test-"));
		tempDirs.push(directory);
		await writeFile(join(directory, "cli.ts"), 'await import("./missing.ts");\n');
		await expect(
			execBuild(
				join(directory, "cli.ts"),
				join(directory, "out"),
				hostTarget(BUN_TARGETS)!,
				settings(directory),
			),
		).rejects.toThrow(
			/missing\.ts[\s\S]*\n {2}If splitting import\(\)ed code into chunks caused this, set package\.json "crust": \{ "lazy": false \} to build without it\.$/,
		);
	});
});

describe("execScriptBuild for Bun", () => {
	const tempDirs: Array<string> = [];

	afterEach(async () => {
		await Promise.all(tempDirs.splice(0).map((path) => rm(path, { recursive: true, force: true })));
	});

	// PUBLIC_PINNED exists only in the pinned runner's environment, so its
	// inlined value proves the bundle was built by that runner.
	const pinnedRunner = () => ({
		command: which("bun")!,
		env: { ...process.env, PUBLIC_PINNED: "pinned-runner" },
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

	function runBundle(outfile: string): Record<string, string | null> {
		const run = spawnSync(which("bun")!, [outfile], {
			env: { PATH: process.env.PATH },
			encoding: "utf8",
			timeout: 10_000,
		});
		expect(run.stderr).toBe("");
		expect(run.status).toBe(0);
		return JSON.parse(run.stdout) as Record<string, string | null>;
	}

	const report = (extra = "") =>
		`console.log(JSON.stringify({ bun: typeof Bun === "undefined" ? null : Bun.version, fromFile: process.env.PUBLIC_FROM_FILE ?? null, pinned: process.env.PUBLIC_PINNED ?? null, secret: process.env.BUILD_SECRET ?? null, marker: typeof __CRUST_BUILT__ !== "undefined"${extra} }));\n`;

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
		if (process.platform !== "win32") {
			expect((await stat(outfile)).mode & 0o111).toBe(0o111);
		}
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

	// 60 and 70 KiB of import()-only code sit either side of SPLIT_MIN_LAZY_BYTES (64 KiB). A
	// require() the entry runs at start-up is not deferred, though Bun splits it into a chunk too.
	it.each([
		{ kib: 70, load: "import", lazy: true, bunPlugins: [], chunks: 1 },
		{ kib: 70, load: "import", lazy: true, bunPlugins: ["./plugin.ts"], chunks: 1 },
		{ kib: 60, load: "import", lazy: true, bunPlugins: [], chunks: 0 },
		{ kib: 60, load: "import", lazy: true, bunPlugins: ["./plugin.ts"], chunks: 0 },
		{ kib: 70, load: "import", lazy: false, bunPlugins: [], chunks: 0 },
		{ kib: 70, load: "require", lazy: true, bunPlugins: [], chunks: 0 },
	])(
		"splits $kib KiB the entry loads through $load() into $chunks chunk(s) (lazy: $lazy, bunPlugins: $bunPlugins)",
		async ({ kib, load, lazy, bunPlugins, chunks }) => {
			const directory = await project();
			await writeFile(
				join(directory, "cli.ts"),
				load === "import"
					? 'const { data } = await import("./lazy.ts");\nconsole.log(data.length);\n'
					: 'const { data } = require("./lazy.ts");\nconsole.log(data.length);\n',
			);
			await writeFile(
				join(directory, "lazy.ts"),
				`export const data = "${"x".repeat(kib * 1024)}";\n`,
			);
			const build = async (name: string, lazySetting: boolean) => {
				const outfile = join(directory, name, "cli.js");
				const written = await execScriptBuild(
					"bun",
					join(directory, "cli.ts"),
					outfile,
					settings(directory, { lazy: lazySetting, bunPlugins }),
				);
				return { outfile, written };
			};
			const { outfile, written } = await build("out", lazy);
			expect(written).toBe(chunks);
			const files = await readdir(join(directory, "out"));
			expect(files.filter((name) => name !== "cli.js")).toHaveLength(chunks);
			const run = spawnSync(which("bun")!, [outfile], { encoding: "utf8", timeout: 10_000 });
			expect(run.stdout).toBe(`${kib * 1024}\n`);
			if (chunks === 0) {
				// One file is the bundle a build without crust.lazy makes, byte for byte.
				const eager = await build("eager", false);
				expect(await readFile(outfile, "utf8")).toBe(await readFile(eager.outfile, "utf8"));
			}
			expect((await readdir(directory)).filter((name) => name.startsWith(".crust-"))).toEqual([]);
			expect(
				(await readdir(join(directory, "out"))).filter((name) => name.startsWith(".")),
			).toEqual([]);
		},
	);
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
			`keeps an import()ed module's externals lazy in a node bundle built by ${path}`,
			async () => {
				const directory = await project();
				await writeFile(
					join(directory, "cli.ts"),
					'if (process.argv[2] === "lazy") console.log((await import("./lazy.ts")).greeting);\nelse console.log("default");\n',
				);
				await writeFile(join(directory, "lazy.ts"), 'export { greeting } from "fake-esm";\n');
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
				const bin = await readdir(join(installed, "bin"));
				expect(bin.toSorted()).toEqual([expect.stringMatching(/^_chunk-\w+\.js$/), "cli.js"]);
				const run = (command?: string) =>
					spawnSync(which("node")!, [outfile, ...(command ? [command] : [])], {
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

		it(`stages only the chunks a split bundle built by ${path} reaches`, async () => {
			const directory = await project();
			await writeFile(join(directory, "a.ts"), 'export const a = () => "a-marker";\n');
			// Bun splits a.ts at this import() before dropping `unused`, and emits a chunk nothing loads.
			await writeFile(
				join(directory, "lib.ts"),
				'export const unused = () => import("./a.ts");\nexport const used = 1;\n',
			);
			await writeFile(
				join(directory, "cli.ts"),
				'import { a } from "./a.ts";\nimport { used } from "./lib.ts";\nconsole.log(a(), used);\n',
			);
			const outfile = join(directory, "out", "cli.js");
			await execScriptBuild(
				"node",
				join(directory, "cli.ts"),
				outfile,
				settings(directory, { bunPlugins, external: ["fake-esm"] }),
			);
			const bin = await readdir(join(directory, "out"));
			expect(bin.toSorted()).toEqual([expect.stringMatching(/^_chunk-\w+\.js$/), "cli.js"]);
			expect(await readFile(outfile, "utf8")).toContain(`./${bin.toSorted()[0]}`);
		});

		it(`stages a chunk only another chunk loads, minified by ${path}`, async () => {
			const directory = await project();
			await writeFile(join(directory, "c.ts"), 'export const c = "c-marker";\n');
			await writeFile(
				join(directory, "b.ts"),
				'export const b = async () => (await import("./c.ts")).c;\n',
			);
			await writeFile(
				join(directory, "cli.ts"),
				'console.log(await (await import("./b.ts")).b());\n',
			);
			const outfile = join(directory, "out", "cli.js");
			await execScriptBuild(
				"node",
				join(directory, "cli.ts"),
				outfile,
				settings(directory, { bunPlugins, minify: true, external: ["fake-esm"] }),
			);
			const chunk = expect.stringMatching(/^_chunk-\w+\.js$/);
			expect((await readdir(join(directory, "out"))).toSorted()).toEqual([chunk, chunk, "cli.js"]);
			const run = spawnSync(which("node")!, [outfile], { encoding: "utf8", timeout: 10_000 });
			expect(run).toMatchObject({ status: 0, stdout: "c-marker\n", stderr: "" });
		});

		it(`refuses a file an import emits beside a split bundle built by ${path}`, async () => {
			const directory = await project();
			await writeFile(join(directory, "asset.bin"), "payload\n");
			await writeFile(
				join(directory, "cli.ts"),
				'import asset from "./asset.bin" with { type: "file" };\nconsole.log(asset);\n',
			);
			const outfile = join(directory, "out", "cli.js");
			await expect(
				execScriptBuild(
					"node",
					join(directory, "cli.ts"),
					outfile,
					settings(directory, { bunPlugins, external: ["fake-esm"] }),
				),
			).rejects.toThrow(
				/^Build failed for .*cli\.js: an import emits asset-\w+\.bin beside the bundle, which the installed CLI cannot locate\./,
			);
			expect(await readdir(join(directory, "out"))).toEqual([]);
		});
	}
});

describe("createBunCompileArgs", () => {
	it("adds ESM bytecode only when asked", () => {
		const args = (bytecode?: boolean) =>
			createBunCompileArgs("/cli.ts", "/out", false, "bun-linux-x64", [], bytecode);
		// ESM: bytecode otherwise defaults to CommonJS, which rejects top-level await.
		expect(args(true)).toEqual(expect.arrayContaining(["--bytecode", "--format=esm"]));
		expect(args()).not.toContain("--bytecode");
		expect(args(false)).not.toContain("--bytecode");
	});
});
