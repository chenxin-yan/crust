import { randomBytes } from "node:crypto";
import { chmod, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import { runProcess } from "@crustjs/utils/process";
import type { RunProcessResult } from "@crustjs/utils/process";

import { NODE_BUILTIN_FILTER } from "./code-cache.ts";
import { processOutput, readBunBuiltins, resolveBunBuildRunner } from "./compilers.ts";
import type { BuildRunner } from "./compilers.ts";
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
 * child process cannot read the stale host value.
 */
export function withDefineEnvironment(
	baseEnv: Readonly<NodeJS.ProcessEnv>,
	define: Readonly<Record<string, string>>,
	platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
	const env = { ...baseEnv };
	for (const [key, literal] of Object.entries(define)) {
		const name = DEFINE_ENV_KEY.exec(key)?.[1];
		const value = name === undefined ? undefined : parseJsonText(literal);
		if (name === undefined || typeof value !== "string") {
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

/** Passed to the selected Bun compiler, which validates feature and locale names. */
export type BunTrim =
	| boolean
	| {
			allow?: ReadonlyArray<string>;
			remove?: ReadonlyArray<string>;
			locales?: ReadonlyArray<string>;
			log?: boolean;
	  };

type BunPluginDriverBuild = {
	entrypoints: [string];
	minify: boolean;
} & (
	| {
			target: "bun";
			compile: {
				target: string;
				outfile: string;
				autoloadBunfig: false;
				aot?: true;
				autoloadDotenv?: true;
				trim?: BunTrim;
			};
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
	explicitEnvFiles: boolean;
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
	/**
	 * Split the build, with each module in `required` its own entry, and write to `report` the
	 * static imports of `outfile` and of each chunk ({@link StartupImportsReport}) instead of a bundle.
	 */
	startupImports?: { required: Array<string>; report: string } | undefined;
};

/**
 * Script that runs `Bun.build` with the project's bundler plugins.
 *
 * `bun build` has no plugin flag, so plugins are loaded by a generated script
 * placed in the project root (project module resolution) and run with the
 * same runner as the CLI path. Every value is embedded via JSON.stringify.
 */
// TODO: Remove explicit PUBLIC_ defines when Bun.build honors the driver's --env-file selection.
// https://github.com/oven-sh/bun/blob/bun-v1.5.0/packages/bun-types/bun.d.ts#L3619
function createBunPluginDriverScript(options: BunPluginDriverOptions): string {
	return `// Generated by crust build for crust.bunPlugins; deleted when the build finishes.
const options = ${JSON.stringify(options)};
const DEFINE = { ...options.define, ...${JSON.stringify(CRUST_BUILD_DEFINE)} };
if (options.explicitEnvFiles) {
	// Bun.build would independently reload .env.local, unlike the snapshot process.
	for (const [key, value] of Object.entries(process.env)) {
		if (/^PUBLIC_[\\p{ID_Continue}$]*$/u.test(key)) DEFINE["process.env." + key] = JSON.stringify(value);
	}
}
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
if (options.startupImports) {
	// First, so no plugin resolves a require() into its requirer's chunk; each such module is an entry.
	plugins.unshift({ name: "crust-require-boundary", setup(build) {
		build.onResolve({ filter: /.*/ }, ({ path, kind }) => (kind === "require-call" ? { path, external: true } : undefined));
	} });
	options.build.entrypoints.push(...options.startupImports.required);
	options.build.splitting = true;
}
const result = await Bun.build({ ...options.build, env: options.explicitEnvFiles ? "disable" : "PUBLIC_*", define: { ...DEFINE, ...options.build.define }, plugins, throw: false, metafile: options.metafile !== undefined || options.startupImports !== undefined });
if (!result.success) {
	for (const log of result.logs) console.error(log);
	process.exit(1);
}
if (options.build.compile) {
	for (const log of result.logs) {
		if (log.level === "warn") console.error(log);
		else if (options.build.compile.trim?.log) console.error(log.message);
	}
}
if (options.startupImports) {
	const meta = typeof result.metafile === "string" ? JSON.parse(result.metafile) : result.metafile;
	// The transpiler rejects the hashbang Bun keeps from the entry.
	const scan = (code) => new Bun.Transpiler({ loader: "js" }).scanImports(code.replace(/^#![^\\n]*/, "")).filter(({ kind }) => kind === "import-statement").map(({ path }) => path);
	await Bun.write(options.startupImports.report, JSON.stringify({
		bundle: scan(await Bun.file(options.outfile).text()),
		chunks: await Promise.all(result.outputs.map(async (output) => ({ path: output.path, entryPoint: meta.outputs[output.path].entryPoint, inputs: Object.keys(meta.outputs[output.path].inputs), imports: scan(await output.text()) }))),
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
	aot?: boolean;
	trim?: BunTrim | undefined;
	/** Bun bundler plugin specifiers; when present the build runs through the generated `Bun.build` driver. */
	bunPlugins: ReadonlyArray<string>;
	/** Package names left as bare imports (`crust.external`); runtime packages only. */
	external: ReadonlyArray<string>;
};

async function runBunPluginDriver(
	build: BunPluginDriverBuild,
	outfilePath: string,
	{ cwd, envFiles, define, bunPlugins }: BundleSettings,
	runner: BuildRunner,
	stripShebang?: Array<string>,
	metafile?: string,
	nodeBuiltins?: string,
	startupImports?: BunPluginDriverOptions["startupImports"],
): Promise<RunProcessResult> {
	const driverPath = join(cwd, `.crust-build-${randomBytes(6).toString("hex")}.ts`);
	await writeFile(
		driverPath,
		createBunPluginDriverScript({
			explicitEnvFiles: envFiles.length > 0,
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
			startupImports,
		}),
	);
	try {
		// No `--define` for this Bun: it would replace the constants in the driver's own code too.
		return await runBuildProcess(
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
	log?: (message: string) => void,
): Promise<void> {
	let result: RunProcessResult;
	if (settings.bunPlugins.length > 0 || typeof settings.trim === "object") {
		const build: BunPluginDriverBuild = {
			entrypoints: [entryPath],
			minify: settings.minify,
			target: "bun",
			compile: {
				target,
				outfile: outfilePath,
				autoloadBunfig: false,
			},
		};
		if (settings.aot) {
			build.compile.aot = true;
			build.compile.autoloadDotenv = true;
		}
		if (settings.trim) {
			build.compile.trim = settings.trim;
		}
		// Bytecode defaults to CommonJS output, which rejects top-level await in entry files.
		if (settings.bytecode) {
			build.bytecode = true;
			build.format = "esm";
		}
		result = await runBunPluginDriver(build, outfilePath, settings, runner);
	} else {
		const args = createBunCompileArgs(entryPath, outfilePath, target, settings);
		result = await runBuildProcess(runner, args, outfilePath, settings.cwd, settings.define);
	}
	// Bun prints progress on stdout, but a successful build can still warn about runtime failures.
	const diagnostics = result.stderr.trimEnd();
	if (log && diagnostics) {
		for (const line of diagnostics.split(/\r?\n/)) {
			log(line);
		}
	}
}

export function createBunCompileArgs(
	entryPath: string,
	outfilePath: string,
	target: string,
	{
		minify,
		envFiles,
		bytecode,
		define,
		aot,
		trim,
	}: Pick<BundleSettings, "minify" | "envFiles" | "bytecode" | "define" | "aot" | "trim">,
): Array<string> {
	return [
		"build",
		"--compile",
		// A standalone otherwise runs the bunfig.toml of whatever directory it is
		// started in, so an unresolvable consumer `preload` would kill it before
		// user code. `.env` autoloading is intentionally left on.
		"--no-compile-autoload-bunfig",
		...(aot ? ["--aot", "--compile-autoload-dotenv"] : []),
		...(trim ? ["--trim"] : []),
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
	return { module: name ?? entryPoints.join(", "), specifier };
}

/** Runs one compiler step; returns its output, which a successful step may still print (warnings). */
export async function runBuildProcess(
	runner: BuildRunner,
	args: ReadonlyArray<string>,
	outfilePath: string,
	cwd: string,
	define: Readonly<Record<string, string>> = {},
): Promise<RunProcessResult> {
	const result = await runProcess(runner.command, args, {
		env: withDefineEnvironment(runner.env, define),
		cwd,
		stdio: "collect",
	});
	if (result.exitCode !== 0) {
		const output = processOutput(result);
		throw new Error(`Build failed for ${outfilePath}${output ? `:\n${output}` : ""}`);
	}
	return result;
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
	// Keep the @bun check until oven-sh/bun#48810 is fixed.
	const stripShebang = await bunShebangPaths(target, entryPath);
	// Splitting can reorder shared-module side effects (oven-sh/bun#50184).
	const metafile = `${outfilePath}.metafile.json`;
	const startupImports = `${outfilePath}.startup-imports.json`;
	const build: BunPluginDriverBuild = {
		entrypoints: [entryPath],
		minify,
		target,
		format: "esm",
		external,
	};
	try {
		if (settings.bunPlugins.length > 0 || stripShebang !== undefined || codeCacheScript) {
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
