import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { runProcess } from "@crustjs/utils/process";

import { NODE_BUILTIN_FILTER } from "./code-cache.ts";
import {
	bunCompileTarget,
	processOutput,
	readBunBuiltins,
	resolveBunBuildRunner,
} from "./compilers.ts";
import type { BuildRunner } from "./compilers.ts";
import { commandModuleSource } from "./lazy-commands.ts";
import { NODE_BUILTIN_MODULES } from "./node-builtins.ts";
import type { BunTarget } from "./targets.ts";

export function toBunEnvFileArgs(envFiles: ReadonlyArray<string>): Array<string> {
	return envFiles.flatMap((envFile) => ["--env-file", envFile]);
}

/**
 * One `--define KEY=VALUE` per constant, for `bun build` and for the Bun that runs an
 * entry. Values are JSON literals (see {@link BundleSettings.define}).
 */
export function toBunDefineArgs(define: Readonly<Record<string, string>>): Array<string> {
	return Object.entries(define).flatMap(([key, value]) => ["--define", `${key}=${value}`]);
}

/**
 * A define key that is also set as an environment variable, NAME in the first group: exactly
 * `process.env.NAME`. A deeper path, such as `process.env.CONFIG.retries`, is an ordinary constant.
 */
export const DEFINE_ENV_KEY = /^process\.env\.([^.]+)$/;

/**
 * `baseEnv` overlaid with the string constants of `process.env.NAME` keys, for every Bun this
 * build runs. Bun replaces a constant only in a module it compiles: one it loads as built
 * (`// @bun`, what `bun build --target=bun` emits) reads the variable while its Command
 * Snapshot is prepared, and an env file's `$NAME` expands from it in both steps.
 *
 * On Windows (`win32`), drops any differently-cased host entry for the same variable so the
 * child process cannot read the stale host value; preserves `BUN_BE_BUN=1` when `baseEnv`
 * runs a standalone `crust` binary as Bun.
 */
export function withDefineEnvironment(
	baseEnv: Readonly<NodeJS.ProcessEnv>,
	define: Readonly<Record<string, string>>,
	platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
	const preserveBunBeBun = baseEnv.BUN_BE_BUN === "1";
	const env = { ...baseEnv };
	for (const [key, literal] of Object.entries(define)) {
		const name = DEFINE_ENV_KEY.exec(key)?.[1];
		const value = name === undefined ? undefined : parseJsonText(literal);
		if (name === undefined || typeof value !== "string") {
			continue;
		}
		if (
			preserveBunBeBun &&
			(platform === "win32" ? name.toLowerCase() === "bun_be_bun" : name === "BUN_BE_BUN")
		) {
			continue;
		}
		if (platform === "win32") {
			const lower = name.toLowerCase();
			for (const existing of Object.keys(env)) {
				if (existing !== name && existing.toLowerCase() === lower) {
					delete env[existing];
				}
			}
		}
		env[name] = value;
	}
	return env;
}

/**
 * Module source the generated driver imports for a `crust.bunPlugins` specifier.
 *
 * Paths become file URLs resolved against the project; bare specifiers are
 * imported as written so they resolve from the project's own node_modules.
 */
export function resolveBunPluginSource(specifier: string, cwd: string): string {
	return specifier.startsWith(".") || isAbsolute(specifier)
		? pathToFileURL(resolve(cwd, specifier)).href
		: specifier;
}

/**
 * Marks every Bun/Node bundle crust produces so the bundler drops code that runs only from
 * source or only during `crust build` (`typeof __CRUST_BUILT__ === "undefined"`), and
 * `artifactPath` can tell a staged bundle from source at runtime. A global, not an environment
 * variable, so no environment can set it; tests assign `globalThis.__CRUST_BUILT__` to run as a
 * built CLI. Spread after the project's `define`, which cannot name it, and never passed to the
 * Command Snapshot's entry run.
 */
const CRUST_BUILD_DEFINE = { __CRUST_BUILT__: "true" } as const;

type BunPluginDriverBuild = {
	entrypoints: [string];
	minify: boolean;
	env: "PUBLIC_*";
} & (
	| {
			target: "bun";
			compile: { target: string; outfile: string; autoloadBunfig: false };
			bytecode?: true;
			format?: "esm";
	  }
	| {
			target: "bun" | "node";
			format: "esm";
			external: ReadonlyArray<string>;
			/** Merged over the define every crust build gets. */
			define?: Readonly<Record<string, string>>;
	  }
);

type BunPluginDriverOptions = {
	plugins: Array<{ specifier: string; source: string }>;
	build: BunPluginDriverBuild;
	/** The project's constants ({@link BundleSettings.define}). */
	define: Readonly<Record<string, string>>;
	outfile: string;
	/** Module paths whose leading shebang line is blanked on load. */
	stripShebang?: Array<string> | undefined;
	/** Where to write Bun's metafile, for builds that read it back. */
	metafile?: string | undefined;
	/** Specifier pattern of the Node built-ins a code cache script reads through `process.getBuiltinModule`. */
	nodeBuiltins?: string | undefined;
	/** Command modules answered with stubs that load them on first use ({@link discoverLazyCommands}). */
	lazyCommands?: LazyCommandModules | undefined;
	/** Write the entry's import graph and each candidate command module's transpiled source here instead of building. */
	lazyCandidates?: string | undefined;
	/** Probe these modules, which {@link createLazyImportScript} read, with stubs and write `{ modules, kept }` to `report` instead of building. */
	lazyVerify?: { candidates: string; modules: LazyCommandModules; report: string } | undefined;
	/**
	 * Split the build, with each module in `required` its own entry, and write to `report` the
	 * static imports of `outfile` and of each chunk ({@link StartupImportsReport}) instead of a bundle.
	 */
	startupImports?: { required: Array<string>; report: string } | undefined;
};

/** Each definition of a command module a stub stands in for: its export names, command name and metadata. */
type LazyCommandStub = {
	exportNames: ReadonlyArray<string>;
	name: string;
	meta: JsonObject;
};
/** Absolute path of each lazy command module to the stubs of its exports. */
export type LazyCommandModules = Readonly<Record<string, ReadonlyArray<LazyCommandStub>>>;

/**
 * Driver code for lazy command modules. Every import of a lazy module, however it resolves, loads
 * the module's file, so every importer and the command tree hold the same stub objects: each a
 * definition with the module's command name and metadata whose recipe `require()`s the real
 * module, loaded under its own path, on first use. The bundler turns that `require()` into a
 * lazy initializer. Core runs a recipe only when the command is routed to or a tool walks it.
 */
const LAZY_COMMANDS_DRIVER = String.raw`
const { dirname, isAbsolute, relative, resolve, sep } = await import("node:path");
const LAZY_REAL = "?crust-lazy-real";
const loaderOf = (file) => /\.[cm]?tsx?$/.test(file) ? (file.endsWith("x") ? "tsx" : "ts") : file.endsWith("x") ? "jsx" : "js";
const stubSource = (file, stubs) =>
	'import { defineCommand } from "@crustjs/core";\n' +
	"const load = () => require(" + JSON.stringify("crust-lazy-real:" + file) + ");\n" +
	'const K = Symbol.for("crust.commandDefinition");\n' +
	stubs.map((stub, i) => "const c" + i + " = defineCommand(" + JSON.stringify(stub.name) + ", " + JSON.stringify(stub.meta) + ", (command) => load()[" + JSON.stringify(stub.exportNames[0]) + "][K].recipe(command));\n").join("") +
	"export { " + stubs.flatMap((stub, i) => stub.exportNames.map((exportName) => "c" + i + " as " + JSON.stringify(exportName))).join(", ") + " };\n";
const realModules = (build) => {
	// Its own path, since the bundler keys a module by path whatever its namespace.
	build.onResolve({ filter: /^crust-lazy-real:/ }, ({ path }) => ({ path: path.slice("crust-lazy-real:".length) + LAZY_REAL, namespace: "crust-lazy-real" }));
	build.onLoad({ filter: /.*/, namespace: "crust-lazy-real" }, async ({ path }) => {
		const file = path.slice(0, -LAZY_REAL.length);
		return { contents: await Bun.file(file).text(), loader: loaderOf(file), resolveDir: dirname(file) };
	});
};
const lazyPlugin = (modules) => ({ name: "crust-lazy-commands", setup(build) {
	const files = Object.keys(modules);
	build.onLoad({ filter: new RegExp("^(?:" + files.map(RegExp.escape).join("|") + ")$") }, ({ path }) => ({ contents: stubSource(path, modules[path]), loader: "js" }));
	realModules(build);
} });
const probe = { entrypoints: options.build.entrypoints, target: options.build.target, format: "esm", external: options.build.external ?? [], define: { ...DEFINE, ...options.build.define }, throw: false };
const named = (file) => relative(process.cwd(), file);
if (options.lazyCandidates) {
	const graph = await Bun.build({ ...probe, plugins, metafile: true });
	if (!graph.success) {
		for (const log of graph.logs) console.error(log);
		process.exit(1);
	}
	const inputs = typeof graph.metafile === "string" ? JSON.parse(graph.metafile).inputs : graph.metafile.inputs;
	const imports = {};
	// A require() may sit in a function that never runs: only an import statement loads its module with its importer.
	const statics = {};
	for (const [path, input] of Object.entries(inputs)) {
		const edges = input.imports.filter((edge) => !edge.external && (edge.kind === "import-statement" || edge.kind === "require-call"));
		imports[resolve(path)] = edges.map((edge) => resolve(edge.path));
		statics[resolve(path)] = edges.filter((edge) => edge.kind === "import-statement").map((edge) => resolve(edge.path));
	}
	const reaches = (from, to) => {
		const seen = new Set([from]);
		for (const file of seen) {
			if (file === to) return true;
			for (const next of imports[file] ?? []) seen.add(next);
		}
		return false;
	};
	const entry = resolve(options.build.entrypoints[0]);
	// Below the project: not "..", "../x" or, on another Windows drive, an absolute path. "..x.ts" is.
	const inside = (path) => path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
	const project = (file) => inside(named(file)) && !/[\\/]node_modules[\\/]/.test(file) && /\.[cm]?[jt]sx?$/.test(file);
	const candidates = [];
	for (const file of Object.keys(imports).filter((file) => file !== entry && project(file) && reaches(entry, file)).sort()) {
		let js;
		try {
			// Bun.Transpiler folds these to constants by default (Bun 1.4.5), which would show the shape
			// check a literal where the source reads the environment; each is defined as itself.
			// shortcut: lists the defaults known to fold, re-probe them when upgrading Bun.
			js = new Bun.Transpiler({ loader: loaderOf(file), define: { "process.env.NODE_ENV": "process.env.NODE_ENV", "process.env.BUN_ENV": "process.env.BUN_ENV", "process.browser": "process.browser" } }).transformSync(new TextDecoder().decode(await Bun.file(file).bytes()));
		} catch (error) {
			// The bundler parses a .js file as JSX, which the js loader rejects; such a module stays eager.
			candidates.push({ file, reason: "its source could not be transpiled (" + (error instanceof Error ? error.message : String(error)).split("\n")[0] + ")" });
			continue;
		}
		const back = (imports[file] ?? []).find((next) => reaches(next, file));
		const reason =
			reaches(file, entry) ? "imports the entry"
			: back !== undefined ? "is part of an import cycle through " + named(back)
			: undefined;
		candidates.push({ file, js, reason });
	}
	await Bun.write(options.lazyCandidates, JSON.stringify({ imports, statics, candidates }));
	process.exit(0);
}
if (options.lazyVerify) {
	const { imports } = JSON.parse(await Bun.file(options.lazyVerify.candidates).text());
	const reaches = (from, to) => {
		const seen = new Set([from]);
		for (const file of seen) {
			if (file === to) return true;
			for (const next of imports[file] ?? []) seen.add(next);
		}
		return false;
	};
	const kept = [];
	const modules = { ...options.lazyVerify.modules };
	// tsconfig.json's transpile options, such as jsxFactory or experimentalDecorators, do not reach
	// the contents an onLoad returns: keep a module only where it bundles to the same code both ways.
	const { mkdtemp, rm } = await import("node:fs/promises");
	const checks = await mkdtemp(resolve(".crust-lazy-check-"));
	try {
		for (const file of Object.keys(modules)) {
			const entries = ["", "crust-lazy-real:"].map((prefix, i) => ({ path: resolve(checks, i + ".js"), code: "export * from " + JSON.stringify(prefix + file) + ";\n" }));
			for (const entry of entries) await Bun.write(entry.path, entry.code);
			const result = await Bun.build({ ...probe, entrypoints: entries.map((entry) => entry.path), minify: true, plugins: [{ name: "crust-lazy-real", setup: realModules }] });
			const code = result.success ? await Promise.all(["0.js", "1.js"].map((name) => result.outputs.find((output) => output.path.endsWith(name)).text())) : [];
			const reason =
				!result.success ? "could not be bundled to load on use (" + String(result.logs[0]).split("\n")[0] + ")"
				: code[0] !== code[1] ? "bundles to other code when loaded on use (a tsconfig.json option such as jsxFactory)"
				: undefined;
			if (reason !== undefined) {
				kept.push(named(file) + ": " + reason);
				delete modules[file];
			}
		}
	} finally {
		await rm(checks, { recursive: true, force: true });
	}
	// A module whose graph has a top-level await cannot be require()d; the bundler names the module.
	while (Object.keys(modules).length > 0) {
		const result = await Bun.build({ ...probe, plugins: [lazyPlugin(modules), ...plugins] });
		if (result.success) break;
		const awaited = result.logs.map((log) => /transitive dependency "([^"]+)" contains a top-level await/.exec(String(log))?.[1]).filter((path) => path !== undefined).map((path) => resolve(path));
		const dropped = Object.keys(modules).filter((file) => awaited.some((path) => reaches(file, path)));
		for (const file of dropped) {
			kept.push(named(file) + ": reaches top-level await in " + named(awaited.find((path) => reaches(file, path))));
			delete modules[file];
		}
		if (dropped.length === 0) {
			for (const file of Object.keys(modules)) delete modules[file];
			kept.push("all command modules: the build with stubs failed (" + String(result.logs[0]).split("\n")[0] + ")");
		}
	}
	await Bun.write(options.lazyVerify.report, JSON.stringify({ modules, kept }));
	process.exit(0);
}
if (options.lazyCommands && Object.keys(options.lazyCommands).length > 0) plugins.unshift(lazyPlugin(options.lazyCommands));
`;

/**
 * The body of the script that imports command modules for {@link discoverLazyCommands}, in a Bun
 * that gets the project's constants as the Command Snapshot's entry run does, which the driver's
 * Bun must not. It reads each module's command names and metadata and writes `{ modules, kept }`.
 * Its first line is `// @bun`, so Bun loads it without replacing a constant in it; the globals it
 * calls, such as `Object` and `Symbol`, rely on that. It names neither `Bun` nor `process`, and
 * takes `exit` from `node:process`.
 */
const LAZY_IMPORT_SCRIPT = String.raw`
import { writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { exit } from "node:process";
import { isDeepStrictEqual } from "node:util";
const K = Symbol.for("crust.commandDefinition");
const kept = [];
const modules = {};
// A stub without the metadata keys set to undefined, which JSON leaves out and Core reads as
// absent. Only those: inside a key's value an Extension may tell the two apart, as when it spreads
// the value over its defaults.
const set = (stub) => ({ ...stub, meta: Object.fromEntries(Object.entries(stub.meta).filter(([, value]) => value !== undefined)) });
for (const [file, exported] of Object.entries(options.modules)) {
	const reason = await (async () => {
		let ns;
		try { ns = await import(file); } catch (error) {
			return "could not be imported at build time (" + (error instanceof Error ? error.message : String(error)).split("\n")[0] + ")";
		}
		const names = Object.keys(ns).sort();
		if (names.join() !== Object.keys(exported).sort().join()) return "its exports differ from its source's";
		const stubs = [];
		for (const exportName of names) {
			const value = ns[exportName];
			const internal = typeof value === "object" && value !== null ? value[K] : undefined;
			if (internal === undefined) return "exports " + exportName + ", which is not a command definition";
			if (internal.inline) return "exports " + exportName + ", an inline command";
			if (internal.name !== value.name) return "exports " + exportName + ", whose name differs from its definition's";
			// One stub per definition, exported under each of its names, so the names stay one object.
			const same = stubs.find((stub) => ns[stub.exportNames[0]] === value);
			if (same) same.exportNames.push(exportName);
			else stubs.push({ exportNames: [exportName], name: internal.name, meta: internal.meta });
		}
		if (!isDeepStrictEqual(JSON.parse(JSON.stringify(stubs)), stubs.map(set))) return "its command metadata is not plain data";
		modules[file] = stubs;
		return undefined;
	})();
	if (reason !== undefined) kept.push(relative(options.cwd, file) + ": " + reason);
}
await writeFile(options.report, JSON.stringify({ modules, kept }));
exit(0);
`;

/**
 * Script that runs `Bun.build` with the project's bundler plugins.
 *
 * `bun build` has no plugin flag, so plugins are loaded by a generated script
 * placed in the project root (project module resolution) and run with the
 * same runner as the CLI path. Every value is embedded via JSON.stringify.
 */
function createBunPluginDriverScript(options: BunPluginDriverOptions): string {
	return `// Generated by crust build for crust.bunPlugins; deleted when the build finishes.
const options = ${JSON.stringify(options)};
const plugins = [];
for (const { specifier, source } of options.plugins) {
	let plugin;
	try {
		plugin = (await import(source)).default;
	} catch (error) {
		// Bun names this (soon deleted) driver as the importer; the project root is the useful location.
		const message = (error instanceof Error ? error.message : String(error)).replace(\` imported from \${import.meta.path}\`, "");
		console.error(\`crust.bunPlugins entry \${specifier} could not be imported from \${process.cwd()}: \${message}\`);
		process.exit(1);
	}
	if (typeof plugin !== "object" || plugin === null || typeof plugin.name !== "string" || typeof plugin.setup !== "function") {
		console.error(\`crust.bunPlugins entry \${specifier} must default-export a Bun bundler plugin ({ name, setup }). Wrap a plugin factory in a module that default-exports the created plugin.\`);
		process.exit(1);
	}
	plugins.push(plugin);
}
if (options.stripShebang) {
	// Last, so a project plugin's onLoad for the entry still wins. The emptied line keeps line numbers.
	plugins.push({ name: "crust-strip-shebang", setup(build) {
		build.onLoad({ filter: new RegExp(\`^(?:\${options.stripShebang.map(RegExp.escape).join("|")})$\`) }, async ({ path, loader }) => ({ contents: (await Bun.file(path).text()).replace(/^#![^\\n]*/, ""), loader }));
	} });
}
if (options.nodeBuiltins) {
	// Last, so a project plugin's onResolve still wins. CommonJS, so a default, named or namespace
	// import reads the module object at use; a built-in this Node lacks throws when its importer runs.
	plugins.push({ name: "crust-node-builtins", setup(build) {
		// The launcher can import built-ins directly. Bundling them as CommonJS drops import attributes.
		build.onResolve({ filter: new RegExp(options.nodeBuiltins) }, ({ path, kind }) => kind === "dynamic-import" ? undefined : { path, namespace: "crust-node-builtin" });
		build.onLoad({ filter: /.*/, namespace: "crust-node-builtin" }, ({ path }) => ({ loader: "js", contents: \`module.exports = process.getBuiltinModule(\${JSON.stringify(path)}) ?? (() => { throw Object.assign(new Error(\${JSON.stringify(\`No such built-in module: \${path}\`)}), { code: "ERR_UNKNOWN_BUILTIN_MODULE" }); })();\` }));
	} });
}
const DEFINE = { ...options.define, ...${JSON.stringify(CRUST_BUILD_DEFINE)} };
${options.lazyCandidates !== undefined || options.lazyVerify !== undefined || options.lazyCommands !== undefined ? LAZY_COMMANDS_DRIVER : ""}
if (options.startupImports) {
	// First, so no plugin resolves a require() into its requirer's chunk; each such module is an entry.
	// A lazy command module's real module stays: the entry imports it statically from source.
	plugins.unshift({ name: "crust-require-boundary", setup(build) {
		build.onResolve({ filter: /.*/ }, ({ path, kind }) => (kind === "require-call" && !path.startsWith("crust-lazy-real:") ? { path, external: true } : undefined));
	} });
	options.build.entrypoints.push(...options.startupImports.required);
	options.build.splitting = true;
}
const result = await Bun.build({ ...options.build, define: { ...DEFINE, ...options.build.define }, plugins, throw: false, metafile: options.metafile !== undefined || options.startupImports !== undefined });
if (!result.success) {
	for (const log of result.logs) console.error(log);
	process.exit(1);
}
if (options.startupImports) {
	const meta = typeof result.metafile === "string" ? JSON.parse(result.metafile) : result.metafile;
	// The transpiler rejects the hashbang Bun keeps from the entry.
	const scan = (code) => new Bun.Transpiler({ loader: "js" }).scanImports(code.replace(/^#![^\\n]*/, "")).filter(({ kind }) => kind === "import-statement").map(({ path }) => path);
	await Bun.write(options.startupImports.report, JSON.stringify({
		bundle: scan(await Bun.file(options.outfile).text()),
		chunks: await Promise.all(result.outputs.map(async (output) => ({ path: output.path, entryPoint: meta.outputs[output.path].entryPoint, inputs: Object.keys(meta.outputs[output.path].inputs), imports: scan(await output.text()), requires: meta.outputs[output.path].imports.filter(({ kind }) => kind === "require-call").map(({ path }) => path) }))),
	}));
	process.exit(0);
}
if (options.metafile) {
	// A JSON string by Bun's types; an object in Bun 1.4.0 to 1.4.5.
	await Bun.write(options.metafile, typeof result.metafile === "string" ? result.metafile : JSON.stringify(result.metafile));
}
if (!options.build.compile) {
	if (result.outputs.length !== 1) {
		// Same refusal as \`bun build --outfile\`: a file-type asset import yields entry + asset.
		console.error("error: cannot write multiple output files without an output directory");
		process.exit(1);
	}
	await Bun.write(options.outfile, result.outputs[0]);
}
`;
}

/** The build settings every Bun bundling step reads; a build plan satisfies it. */
export type BundleSettings = {
	cwd: string;
	minify: boolean;
	/**
	 * Env files whose `PUBLIC_*` values are inlined, as those of the build's own
	 * environment are, which wins over the files. An unset variable stays a run-time read.
	 */
	envFiles: ReadonlyArray<string>;
	/**
	 * Build-time constants: each key is the expression to replace, each value the JSON
	 * literal that replaces it (Bun's `define`). Inlined whatever the environment holds.
	 */
	define: Readonly<Record<string, string>>;
	/**
	 * Precompile Bun standalone executables to bytecode (`--bytecode`). Bun embeds
	 * it with its own runtime, so it always matches; Node cannot read it.
	 */
	bytecode?: boolean;
	/** Bun bundler plugin specifiers; when present the build runs through the generated `Bun.build` driver. */
	bunPlugins: ReadonlyArray<string>;
	/** Package names left as bare imports (`crust.external`); runtime packages only. */
	external: ReadonlyArray<string>;
	/** Command modules answered with stubs ({@link discoverLazyCommands}); the build runs through the driver. */
	lazyCommands?: LazyCommandModules | undefined;
};

async function runBunPluginDriver(
	build: BunPluginDriverBuild,
	outfilePath: string,
	{ cwd, envFiles, define, bunPlugins, lazyCommands }: BundleSettings,
	runner: BuildRunner,
	stripShebang?: Array<string>,
	metafile?: string,
	nodeBuiltins?: string,
	lazy?: Pick<BunPluginDriverOptions, "lazyCandidates" | "lazyVerify">,
	startupImports?: BunPluginDriverOptions["startupImports"],
): Promise<void> {
	const driverPath = join(cwd, `.crust-build-${randomBytes(6).toString("hex")}.ts`);
	await writeFile(
		driverPath,
		createBunPluginDriverScript({
			plugins: bunPlugins.map((specifier) => ({
				specifier,
				source: resolveBunPluginSource(specifier, cwd),
			})),
			build,
			define,
			outfile: outfilePath,
			stripShebang,
			metafile,
			nodeBuiltins,
			lazyCommands,
			...lazy,
			startupImports,
		}),
	);
	try {
		// The runtime loads env files before the script runs, so `env: "PUBLIC_*"`
		// inlines the same values as the CLI path's --env-file/--env flags.
		// No `--define` for this Bun: it would replace the constants in the driver's own code too.
		await runBuildProcess(
			runner,
			[...toBunEnvFileArgs(envFiles), driverPath],
			outfilePath,
			cwd,
			define,
		);
	} finally {
		await rm(driverPath, { force: true });
	}
}

/** The entry and its real path when its `#!/usr/bin/env bun` line must be blanked for a Node bundle (see `execScriptBuild`). */
async function bunShebangPaths(
	target: "bun" | "node",
	entryPath: string,
): Promise<Array<string> | undefined> {
	return target === "node" && /^#![^\n]*\bbun\b/.test(await readFile(entryPath, "utf8"))
		? [entryPath, await realpath(entryPath)]
		: undefined;
}

/** The array a JSON value holds, or none: `Array.isArray` would widen it to `any[]`. */
const jsonArray = (value: JsonValue | undefined): ReadonlyArray<JsonValue> =>
	typeof value === "object" && value !== null && !isJsonObject(value) ? value : [];

/** The `{ modules, kept }` a run of {@link discoverLazyCommands} wrote to `reportPath`. */
async function readLazyReport(
	reportPath: string,
	entryPath: string,
): Promise<{ modules: Record<string, Array<LazyCommandStub>>; kept: Array<string> }> {
	const report = parseJsonText(await readFile(reportPath, "utf8"));
	if (!isJsonObject(report) || !isJsonObject(report.modules) || !isStringArray(report.kept)) {
		throw new Error(`Lazy command discovery for ${entryPath} wrote no report.`);
	}
	const modules: Record<string, Array<LazyCommandStub>> = {};
	for (const [file, stubs] of Object.entries(report.modules)) {
		modules[file] = [];
		for (const stub of jsonArray(stubs)) {
			if (
				isJsonObject(stub) &&
				isStringArray(stub.exportNames) &&
				typeof stub.name === "string" &&
				isJsonObject(stub.meta)
			) {
				modules[file].push({ exportNames: stub.exportNames, name: stub.name, meta: stub.meta });
			}
		}
	}
	return { modules, kept: report.kept };
}

/**
 * Finds the command modules of `entryPath` a build answers with stubs that load them on first use
 * (`crust.lazy`), and why each other command module stays eager (`kept`, `<file>: <reason>`).
 * `startup` are the modules a bundle loads as it starts: those the entry reaches through `import`
 * statements without passing through one of `modules`. `onUse` are the modules that `import`
 * statements of `modules` reach and nothing loaded at startup can, so each loads with the first
 * of them that does. A module a `require()` may load at startup is in neither: the call may run
 * at once or sit in code that never runs.
 *
 * With `crust.bunPlugins` every command module stays eager, with one line: the import run reads a
 * command's name and metadata by importing its module, which no bundler plugin reaches, and a
 * plugin may supply or change any module that feeds them.
 *
 * Three Bun runs. The first, of the driver, takes the bundler's static graph and, for each project
 * module the entry imports statically, its source as `Bun.Transpiler` prints it, or why it cannot
 * be lazy: its source cannot be transpiled, it imports the entry, or it is in an import cycle. This
 * process judges each source ({@link commandModuleSource}); a module that exports no
 * `defineCommand()` result is not a command module and stays eager without a line. The second
 * ({@link LAZY_IMPORT_SCRIPT}) imports only the command modules that passed, as the Command
 * Snapshot pass imports them, with its env files and constants, and keeps those whose exports are
 * all command definitions, none `inline`, with JSON metadata; when that run ends without its
 * report, as when a module ends the process as it loads, every command module stays eager, with
 * one line. The third, of the driver again and
 * so without the constants in its own code, keeps those that bundle to the same code when loaded
 * on use as when imported, and drops each a bundle cannot `require()` because it reaches a
 * top-level await.
 */
export async function discoverLazyCommands(
	target: "bun" | "node",
	entryPath: string,
	settings: BundleSettings,
	runner: BuildRunner = resolveBunBuildRunner(),
): Promise<{
	modules: LazyCommandModules;
	kept: Array<string>;
	startup: Array<string>;
	onUse: Array<string>;
}> {
	if (settings.bunPlugins.length > 0) {
		return {
			startup: [],
			onUse: [],
			modules: {},
			kept: ["all command modules: crust.bunPlugins is set"],
		};
	}
	// Out of the project: a build that is killed cannot clean up after itself. The script imports
	// command modules by absolute path, so where it is makes no difference to what they resolve.
	const scratch = await mkdtemp(join(tmpdir(), "crust-lazy-"));
	const candidatesPath = join(scratch, "candidates.json");
	const reportPath = join(scratch, "report.json");
	const importPath = join(scratch, "import.mjs");
	const build: BunPluginDriverBuild = {
		entrypoints: [entryPath],
		minify: settings.minify,
		env: "PUBLIC_*",
		target,
		format: "esm",
		external: settings.external,
	};
	const driverSettings = { ...settings, lazyCommands: undefined };
	const stripShebang = await bunShebangPaths(target, entryPath);
	const run = (
		outfile: string,
		lazy: Pick<BunPluginDriverOptions, "lazyCandidates" | "lazyVerify">,
	) =>
		runBunPluginDriver(
			build,
			outfile,
			driverSettings,
			runner,
			stripShebang,
			undefined,
			undefined,
			lazy,
		);
	try {
		await run(candidatesPath, { lazyCandidates: candidatesPath });
		const found = parseJsonText(await readFile(candidatesPath, "utf8"));
		const kept: Array<string> = [];
		const verify: Record<string, Record<string, string>> = {};
		for (const candidate of jsonArray(isJsonObject(found) ? found.candidates : undefined)) {
			if (!isJsonObject(candidate) || typeof candidate.file !== "string") {
				continue;
			}
			// Without a source, whether it is a command module is unknown, so it gets a line either way.
			if (typeof candidate.js !== "string") {
				kept.push(
					`${relative(settings.cwd, candidate.file)}: ${typeof candidate.reason === "string" ? candidate.reason : "its source could not be transpiled"}`,
				);
				continue;
			}
			const source = commandModuleSource(candidate.js);
			const reason = typeof candidate.reason === "string" ? candidate.reason : source.reason;
			// Only a module exporting a defineCommand() result is a command module; any other is eager without saying so.
			if (!source.exportsDefinition) {
				continue;
			}
			if (reason === undefined) {
				verify[candidate.file] = source.exports;
			} else {
				kept.push(`${relative(settings.cwd, candidate.file)}: ${reason}`);
			}
		}
		let modules: LazyCommandModules = {};
		if (Object.keys(verify).length > 0) {
			await writeFile(
				importPath,
				`// @bun\nconst options = ${JSON.stringify({ cwd: settings.cwd, modules: verify, report: reportPath })};${LAZY_IMPORT_SCRIPT}`,
			);
			let imported: Awaited<ReturnType<typeof readLazyReport>> = { modules: {}, kept: [] };
			let output = "";
			try {
				// Run as the Command Snapshot's entry is: its env files, constants and variables.
				output = await runBuildProcess(
					runner,
					[...toBunEnvFileArgs(settings.envFiles), ...toBunDefineArgs(settings.define), importPath],
					reportPath,
					settings.cwd,
					settings.define,
				);
				imported = await readLazyReport(reportPath, entryPath);
			} catch (error) {
				// A module that ends the process as it loads leaves no report, whatever its exit code:
				// by itself it lacks what the entry set up first. The eager build needs no import.
				// What the run printed: returned for exit code 0, after the error's first line otherwise.
				const failure = error instanceof Error ? error.message : String(error);
				const said = (output || failure.split("\n").slice(1).join("\n")).trim().split(/\r?\n/)[0];
				kept.push(
					`all command modules: the run that imports them ended before reporting${said ? ` (${said})` : ""}`,
				);
			}
			kept.push(...imported.kept);
			if (Object.keys(imported.modules).length > 0) {
				await run(reportPath, {
					lazyVerify: { candidates: candidatesPath, modules: imported.modules, report: reportPath },
				});
				const checked = await readLazyReport(reportPath, entryPath);
				kept.push(...checked.kept);
				modules = checked.modules;
			}
		}
		const graphs = isJsonObject(found) ? found : {};
		// What `from` reaches over `edges`. A lazy module is a stand-in until its command runs, so
		// what only it imports waits too.
		const reach = (from: ReadonlyArray<string>, edges: JsonValue | undefined): Set<string> => {
			const reached = new Set(from);
			for (const file of reached) {
				const imported = isJsonObject(edges) ? edges[file] : undefined;
				for (const next of isStringArray(imported) ? imported : []) {
					if (!Object.hasOwn(modules, next)) {
						reached.add(next);
					}
				}
			}
			return reached;
		};
		const entry = [resolve(entryPath)];
		// With require() calls too: whether each runs at startup is not known.
		const maybeAtStartup = reach(entry, graphs.imports);
		return {
			modules,
			kept: kept.toSorted(),
			startup: [...reach(entry, graphs.statics)],
			onUse: [...reach(Object.keys(modules), graphs.statics)].filter(
				(file) => !maybeAtStartup.has(file),
			),
		};
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}
}

/**
 * Compile a single entry file to a standalone executable.
 *
 * Uses `bun build --compile` as a subprocess so the standalone compiler runs
 * in Bun's CLI process rather than inside the current Crust runtime.
 * This avoids in-process compiler issues seen on some host/target
 * combinations while still supporting env-file loading natively.
 *
 * @param entryPath - Absolute path to the entry file
 * @param outfilePath - Absolute path to the output binary
 * @param target - Bun compile target
 * @param runner - The selected Bun compiler (`resolveBinaryCompiler`)
 * @throws {Error} If the build fails
 */
export async function execBuild(
	entryPath: string,
	outfilePath: string,
	target: BunTarget,
	settings: BundleSettings,
	runner: BuildRunner = resolveBunBuildRunner(),
): Promise<void> {
	// TODO: one file, as in execScriptBuild, until https://github.com/oven-sh/bun/issues/50184 is fixed.
	const compileTarget = bunCompileTarget(target, runner);
	if (settings.bunPlugins.length > 0 || settings.lazyCommands !== undefined) {
		const build: BunPluginDriverBuild = {
			entrypoints: [entryPath],
			minify: settings.minify,
			env: "PUBLIC_*",
			target: "bun",
			compile: {
				target: compileTarget,
				outfile: outfilePath,
				autoloadBunfig: false,
			},
		};
		// Bytecode defaults to CommonJS output, which rejects top-level await in entry files.
		if (settings.bytecode) {
			build.bytecode = true;
			build.format = "esm";
		}
		await runBunPluginDriver(build, outfilePath, settings, runner);
		return;
	}
	const args = createBunCompileArgs(
		entryPath,
		outfilePath,
		settings.minify,
		compileTarget,
		settings.envFiles,
		settings.bytecode,
		settings.define,
	);
	await runBuildProcess(runner, args, outfilePath, settings.cwd, settings.define);
}

export function createBunCompileArgs(
	entryPath: string,
	outfilePath: string,
	minify: boolean,
	target: string,
	envFiles: ReadonlyArray<string> = [],
	bytecode = false,
	define: Readonly<Record<string, string>> = {},
): Array<string> {
	return [
		"build",
		"--compile",
		// A standalone otherwise runs the bunfig.toml of whatever directory it is
		// started in, so an unresolvable consumer `preload` would kill it before
		// user code. `.env` autoloading is intentionally left on.
		"--no-compile-autoload-bunfig",
		...toBunEnvFileArgs(envFiles),
		"--env=PUBLIC_*",
		...toBunDefineArgs({ ...define, ...CRUST_BUILD_DEFINE }),
		"--outfile",
		outfilePath,
		...(minify ? ["--minify"] : []),
		// Bytecode defaults to CommonJS output, which rejects top-level await in entry files.
		...(bytecode ? ["--bytecode", "--format=esm"] : []),
		"--target",
		target,
		entryPath,
	];
}

/** Whether every supported Node.js provides `specifier`: a listed name, or `node:` and one. */
function isNodeBuiltin(specifier: string): boolean {
	return (
		NODE_BUILTIN_MODULES.has(specifier) ||
		(specifier.startsWith("node:") && NODE_BUILTIN_MODULES.has(specifier.slice("node:".length)))
	);
}

type MetafileModule = {
	name: string;
	format: string | undefined;
	/** A bundled module's path is absolute; an external's is the specifier. */
	imports: Array<{ path: string; kind: string; external: boolean }>;
};

/**
 * Each input module of a Bun metafile by absolute path. Paths are resolved against `cwd`: Bun 1.3
 * writes the imports' paths absolute, its keys relative.
 */
function metafileModules(meta: JsonValue, cwd: string): Map<string, MetafileModule> {
	const inputs = isJsonObject(meta) && isJsonObject(meta.inputs) ? meta.inputs : {};
	const modules = new Map<string, MetafileModule>();
	for (const [name, input] of Object.entries(inputs)) {
		const edges: ReadonlyArray<JsonValue> =
			isJsonObject(input) && Array.isArray(input.imports) ? input.imports : [];
		modules.set(resolve(cwd, name), {
			name,
			format: isJsonObject(input) && typeof input.format === "string" ? input.format : undefined,
			imports: edges.flatMap((edge) =>
				isJsonObject(edge) && typeof edge.path === "string" && typeof edge.kind === "string"
					? [
							{
								path: edge.external === true ? edge.path : resolve(cwd, edge.path),
								kind: edge.kind,
								external: edge.external === true,
							},
						]
					: [],
			),
		});
	}
	return modules;
}

/** The static imports Bun emitted in a one-file bundle and in each chunk of a split build of the same entry. */
type StartupImportsReport = {
	bundle: Array<string>;
	chunks: Array<{
		path: string;
		entryPoint: string | undefined;
		inputs: Array<string>;
		imports: Array<string>;
		/**
		 * Chunks it `require()`s, relative to the build's root: on the Bun target, a lazy command
		 * module's real module, through an `import.meta.require` the import scan does not see.
		 */
		requires: Array<string>;
	}>;
};

function parseStartupImportsReport(value: JsonValue): StartupImportsReport {
	const chunks: ReadonlyArray<JsonValue> =
		isJsonObject(value) && Array.isArray(value.chunks) ? value.chunks : [];
	return {
		bundle: isJsonObject(value) && isStringArray(value.bundle) ? value.bundle : [],
		chunks: chunks.flatMap((chunk) =>
			isJsonObject(chunk) &&
			typeof chunk.path === "string" &&
			isStringArray(chunk.inputs) &&
			isStringArray(chunk.imports)
				? [
						{
							path: posix.normalize(chunk.path.replaceAll("\\", "/")),
							entryPoint: typeof chunk.entryPoint === "string" ? chunk.entryPoint : undefined,
							inputs: chunk.inputs,
							imports: chunk.imports,
							requires: isStringArray(chunk.requires) ? chunk.requires : [],
						},
					]
				: [],
		),
	};
}

/**
 * A static import the one-file bundle carries that running from source does not load at start-up,
 * and a module that imports it, from the bundle's Bun metafile. A one-file bundle loads every
 * static import at start-up, those of a module the entry reaches only through `import()` or
 * `require()` included. So each must be a built-in of the target runtime (`builtins` returns those
 * of the specifiers it is given, asked only when a module imports something statically) or an import that a split
 * build of the same entry emits in the chunks the entry loads statically. Bun emits only the
 * imports it keeps, not one used only as a type or one of code it drops, and there a `require()`d
 * module is an entry of its own, so those chunks import what the entry loads at start-up from
 * source. `splitBuild` runs that build ({@link BunPluginDriverOptions.startupImports}); it runs
 * only when a module imports something else statically.
 */
async function importHoistedToStartup(
	meta: JsonValue,
	builtins: (specifiers: ReadonlyArray<string>) => Promise<ReadonlySet<string>>,
	cwd: string,
	splitBuild: (required: Array<string>) => Promise<JsonValue>,
): Promise<{ module: string; specifier: string } | undefined> {
	const modules = metafileModules(meta, cwd);
	const staticImports = [...modules.values()].flatMap((module) =>
		module.imports.flatMap((edge) =>
			edge.external && edge.kind === "import-statement" ? [edge.path] : [],
		),
	);
	if (staticImports.length === 0) {
		return undefined;
	}
	const provided = await builtins([...new Set(staticImports)]);
	const foreign = (specifier: string) => !provided.has(specifier);
	if (!staticImports.some(foreign)) {
		return undefined;
	}
	const importsStatically = (path: string, specifier: string) =>
		modules
			.get(path)
			?.imports.some(
				(edge) => edge.external && edge.kind === "import-statement" && edge.path === specifier,
			) === true;
	// Only an ES module has static imports. A plugin's virtual module is no file an entry can name.
	const required = new Set(
		[...modules.values()].flatMap((module) =>
			module.imports.flatMap((edge) =>
				!edge.external && edge.kind === "require-call" && modules.get(edge.path)?.format === "esm"
					? [edge.path]
					: [],
			),
		),
	);
	const files = await Promise.all(
		[...required].map(async (path) =>
			(await stat(path).catch(() => undefined))?.isFile() === true ? [path] : [],
		),
	);
	const report = parseStartupImportsReport(await splitBuild(files.flat()));
	const outputs = isJsonObject(meta) && isJsonObject(meta.outputs) ? meta.outputs : {};
	const entryPoints = Object.values(outputs).flatMap((output) =>
		isJsonObject(output) && typeof output.entryPoint === "string" ? [output.entryPoint] : [],
	);
	const chunks = new Map(report.chunks.map((chunk) => [chunk.path, chunk]));
	const chunkImported = (from: string, specifier: string) =>
		specifier.startsWith(".") ? chunks.get(posix.join(posix.dirname(from), specifier)) : undefined;
	const startup = new Set(
		report.chunks.filter(
			(chunk) => chunk.entryPoint !== undefined && entryPoints.includes(chunk.entryPoint),
		),
	);
	for (const chunk of startup) {
		for (const specifier of chunk.imports) {
			const imported = chunkImported(chunk.path, specifier);
			if (imported !== undefined) {
				startup.add(imported);
			}
		}
		// A lazy command module's real module, which the entry imports statically from source.
		for (const path of chunk.requires) {
			const realModule = chunks.get(posix.normalize(path));
			if (realModule !== undefined) {
				startup.add(realModule);
			}
		}
	}
	const loadedAtStartup = new Set(
		[...startup].flatMap((chunk) =>
			chunk.imports.filter((specifier) => chunkImported(chunk.path, specifier) === undefined),
		),
	);
	const specifier = report.bundle.find((name) => foreign(name) && !loadedAtStartup.has(name));
	if (specifier === undefined) {
		return undefined;
	}
	// Bun lists an import it erases too, so a module of a chunk that emits it comes first.
	const startupModules = new Set(
		[...startup].flatMap((chunk) => chunk.inputs.map((name) => resolve(cwd, name))),
	);
	const deferred = [
		...report.chunks
			.filter((chunk) => !startup.has(chunk) && chunk.imports.includes(specifier))
			.flatMap((chunk) => chunk.inputs.map((name) => resolve(cwd, name))),
		...modules.keys(),
	].filter((path) => !startupModules.has(path));
	const module =
		deferred.find((path) => importsStatically(path, specifier)) ??
		[...modules.keys()].find((path) => importsStatically(path, specifier));
	const name = module === undefined ? undefined : modules.get(module)?.name;
	// A lazy command module's real module is listed under the stand-in plugin's namespace and by
	// its absolute path: the message names the file as it names any other.
	const real =
		name === undefined ? undefined : /^crust-lazy-real:(.*)\?crust-lazy-real$/.exec(name);
	return {
		module: real?.[1] ? relative(cwd, real[1]) : (name ?? entryPoints.join(", ")),
		specifier,
	};
}

/** Runs one compiler step; returns its output, which a successful step may still print (warnings). */
export async function runBuildProcess(
	runner: BuildRunner,
	args: ReadonlyArray<string>,
	outfilePath: string,
	cwd: string,
	define: Readonly<Record<string, string>> = {},
): Promise<string> {
	const result = await runProcess(runner.command, args, {
		env: withDefineEnvironment(runner.env, define),
		cwd,
		stdio: "collect",
	});
	const output = processOutput(result);
	if (result.exitCode !== 0) {
		throw new Error(`Build failed for ${outfilePath}${output ? `:\n${output}` : ""}`);
	}
	return output;
}

/**
 * Bundle a runtime package entry as ESM behind `#!/usr/bin/env <target>`: for
 * Node, or Bun-targeted so the installed bin launches with Bun rather than Node.
 * `codeCacheScript` builds a code cache launcher's bundle:
 * Node built-ins are read through `process.getBuiltinModule` ({@link NODE_BUILTIN_FILTER}).
 */
export async function execScriptBuild(
	target: "bun" | "node",
	entryPath: string,
	outfilePath: string,
	settings: BundleSettings,
	runner: BuildRunner = resolveBunBuildRunner(),
	codeCacheScript = false,
): Promise<void> {
	const { cwd, minify, envFiles, define, external } = settings;
	// Bun bundles an entry starting `#!/usr/bin/env bun` as Bun code even for `--target node`
	// (bundle_v2.rs target_from_hashbang, Bun 1.4.4); any other bun shebang is blanked too,
	// harmlessly, since the output gets its own. The output is marked `// @bun` and
	// `import.meta.main` lowers to a `__require` Node lacks. The driver blanks that line
	// as the entry loads, keeping its path, so back-imports and a symlinked entry's
	// relative imports resolve as before. Bun hands onLoad the real path.
	// TODO: Bun documents the shebang as replacing only the default target. Drop the blanking and
	// the `// @bun` check below once https://github.com/oven-sh/bun/issues/48810 is fixed.
	const stripShebang = await bunShebangPaths(target, entryPath);
	// TODO: the bundle is one file because Bun's `--splitting` runs a module that chunks share
	// before modules that precede it in import order. Split again, with no configuration key,
	// once https://github.com/oven-sh/bun/issues/50184 is fixed.
	// Read back to find imports the one file would load at start-up; never staged.
	const metafile = `${outfilePath}.metafile.json`;
	const startupImports = `${outfilePath}.startup-imports.json`;
	const build: BunPluginDriverBuild = {
		entrypoints: [entryPath],
		minify,
		env: "PUBLIC_*",
		target,
		format: "esm",
		external,
	};
	try {
		if (
			settings.bunPlugins.length > 0 ||
			stripShebang !== undefined ||
			codeCacheScript ||
			settings.lazyCommands !== undefined
		) {
			await runBunPluginDriver(
				build,
				outfilePath,
				settings,
				runner,
				stripShebang,
				metafile,
				codeCacheScript ? NODE_BUILTIN_FILTER : undefined,
			);
		} else {
			await runBuildProcess(
				runner,
				[
					"build",
					...toBunEnvFileArgs(envFiles),
					"--env=PUBLIC_*",
					...toBunDefineArgs({ ...define, ...CRUST_BUILD_DEFINE }),
					"--target",
					target,
					"--format",
					"esm",
					...external.flatMap((name) => ["--external", name]),
					`--metafile=${metafile}`,
					"--outfile",
					outfilePath,
					...(minify ? ["--minify"] : []),
					entryPath,
				],
				outfilePath,
				cwd,
				define,
			);
		}
		const hoisted = await importHoistedToStartup(
			parseJsonText(await readFile(metafile, "utf8")),
			async (specifiers) =>
				target === "node"
					? new Set(specifiers.filter(isNodeBuiltin))
					: readBunBuiltins(runner, cwd, specifiers),
			cwd,
			async (required) => {
				await runBunPluginDriver(
					build,
					outfilePath,
					settings,
					runner,
					stripShebang,
					undefined,
					codeCacheScript ? NODE_BUILTIN_FILTER : undefined,
					undefined,
					{ required, report: startupImports },
				);
				return parseJsonText(await readFile(startupImports, "utf8"));
			},
		);
		if (hoisted !== undefined) {
			throw new Error(
				`Build failed for ${outfilePath}: ${hoisted.module} imports ${hoisted.specifier} with a static import, and the entry reaches ${hoisted.module} only through import() or require(). The bundle is one file, which would load ${hoisted.specifier} at start-up for every command.\n  In ${hoisted.module}, load it where it is used with await import(${JSON.stringify(hoisted.specifier)}), which behaves the same from source.`,
			);
		}
	} finally {
		await Promise.all([metafile, startupImports].map((path) => rm(path, { force: true })));
	}

	const output = (await readFile(outfilePath, "utf8")).replace(/^#![^\n]*(?:\n|$)/, "");
	if (target === "node" && output.startsWith("// @bun")) {
		// Only a crust.bunPlugins onLoad that returns the entry itself gets here: it runs instead of the blanking one.
		throw new Error(
			`Build failed for ${outfilePath}: Bun emitted Bun-only code for a Node bundle because the entry reached it starting with "#!/usr/bin/env bun".\n  Remove that line from ${entryPath}, or from what a crust.bunPlugins onLoad hook returns for it.`,
		);
	}
	await writeFile(outfilePath, `#!/usr/bin/env ${target}\n${output}`);
	if (process.platform !== "win32") {
		await chmod(outfilePath, 0o755);
	}
}
