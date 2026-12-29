import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";

import { runBuildProcess } from "./bundle.ts";
import {
	cacheDirectorySource,
	compileAsFunctionBody,
	needsBindingCheck,
	readImportMetaFromLauncher,
	scriptErrorReason,
} from "./code-cache.ts";
import { evaluateWithRunner, readBunBuiltins } from "./compilers.ts";
import type { BuildRunner } from "./compilers.ts";

type WrappedBundle = {
	/** A CommonJS module that exports the bundle as a function. */
	source: string;
	/** The launcher's static imports. */
	imports: string;
	/** What the launcher calls the function with. */
	args: string;
};

/**
 * Most built CLIs need only import.meta rewritten. Use the selected Bun's parser on the
 * finished bundle, after it has resolved each module's import.meta.main. Leave binding
 * checks, static imports and unminified source to the lossless syntax-tree rewrite.
 */
async function launcherBody(
	code: string,
	bundlePath: string,
	runner: BuildRunner,
	nativeRewrite: boolean,
) {
	if (
		nativeRewrite &&
		code.includes("import.meta") &&
		!/\bimport\b(?!\.meta\b)/.test(code) &&
		!needsBindingCheck(code)
	) {
		// The first build can inline a local alias of process.env. Don't fold the
		// resulting runtime reads into constants when rewriting import.meta.
		const result = await evaluateWithRunner(
			runner,
			"new Bun.Transpiler({ loader: 'js', target: 'bun', minifyWhitespace: true, define: {" +
				"'import.meta': '__crustImportMeta'," +
				"'process.env.NODE_ENV': 'process.env.NODE_ENV'," +
				"'process.env.BUN_ENV': 'process.env.BUN_ENV'," +
				"'process.browser': 'process.browser'" +
				"} }).transformSync(require('node:fs').readFileSync(process.env.CRUST_INTERNAL_BUNDLE, 'utf8'))",
			{ cwd: dirname(bundlePath), env: { ...runner.env, CRUST_INTERNAL_BUNDLE: bundlePath } },
		).catch(() => undefined);
		if (result?.value !== undefined) {
			return { code: result.value, name: "__crustImportMeta", imports: [] };
		}
	}
	return readImportMetaFromLauncher(code);
}

/** Keep built-in imports in the ESM launcher for their default exports, namespace identity
 * and link errors. External packages can have live bindings, so those bundles stay plain. */
async function wrapBundle(
	bundlePath: string,
	runner: BuildRunner,
	nativeRewrite: boolean,
): Promise<WrappedBundle | { reason: string }> {
	const output = (await readFile(bundlePath, "utf8")).replace(/^#![^\n]*\n/, "");
	if (!output.startsWith("// @bun\n")) {
		return { reason: "Bun did not mark the bundle as Bun code (// @bun)" };
	}
	const code = output.slice("// @bun\n".length);
	const read = await launcherBody(code, bundlePath, runner, nativeRewrite);
	if ("reason" in read) {
		return read;
	}
	const body = read.code;
	const imports: Array<string> = [];
	const names: Array<string> = [];
	if (read.imports.length) {
		const specifiers = new Set(read.imports.map(({ source }) => String(source.value)));
		const builtins = await readBunBuiltins(runner, dirname(bundlePath), [...specifiers]);
		for (const { source, specifiers: bindings, start, end } of read.imports) {
			if (!builtins.has(String(source.value))) {
				return { reason: `it imports ${source.value} statically` };
			}
			imports.push(code.slice(start, end));
			names.push(...bindings.map(({ local }) => local.name));
		}
	}
	// The bindings of a built-in change only through this call.
	if (names.length > 0 && output.includes("syncBuiltinESMExports")) {
		return { reason: "it updates the built-ins it imports with syncBuiltinESMExports" };
	}
	if (names.includes("globalThis")) {
		return { reason: "it imports a binding named globalThis, which its launcher reads" };
	}
	try {
		compileAsFunctionBody(body);
	} catch (error) {
		return { reason: scriptErrorReason(body, error) };
	}
	return {
		source: `"use strict";\nmodule.exports = async function (${[read.name, ...names].join(", ")}) {\n${body}\n};\n`,
		imports: imports.map((line) => `${line}\n`).join(""),
		args: ["import.meta", ...names].join(", "),
	};
}

/** How a Bun package starts faster than from its plain bundle. */
type BunLauncherKind = "bytecode" | "code cache";

/**
 * Turns a Bun package's bundle into a launcher at `outfile` and a CommonJS file beside it that
 * exports the bundle as a function of the launcher's `import.meta` ({@link wrapBundle}), or returns
 * why it cannot be:
 *
 * - `bytecode`: `_<name>.bytecode.js` and the `.jsc` Bun compiled it to. Bun checks the bytecode
 *   against its own version and the source on each load and compiles the source when they do not
 *   match, so any other Bun runs the same file.
 * - `code cache`: `_<name>.cjs`, which Bun compiles on the user's machine
 *   ({@link codeCacheLauncherSource}). Bun writes no cache, and says nothing, for a file it marked
 *   as its own output (`// @bun @bun-cjs`), so this one ships without the mark and the wrapper
 *   function that goes with it.
 */
export async function installBunLauncher(
	kind: BunLauncherKind,
	outfile: string,
	minify: boolean,
	runner: BuildRunner,
	buildBundle: (bundlePath: string) => Promise<void>,
	buildLauncher: (launcherEntry: string) => Promise<void>,
): Promise<string | undefined> {
	const binDir = dirname(outfile);
	const command = basename(outfile, ".js");
	const bytecode = kind === "bytecode";
	// No command name starts with `_`, so this cannot replace another command's bundle.
	const bundleName = `_${command}${bytecode ? ".bytecode.js" : ".cjs"}`;
	const shipped = bytecode ? [bundleName, `${bundleName}.jsc`] : [bundleName];
	const workDir = await mkdtemp(join(binDir, ".crust-bun-"));
	// Also clears what an earlier build of this bundle installed, for any return but success.
	let installed = false;
	try {
		const bundlePath = join(workDir, basename(outfile));
		await buildBundle(bundlePath);
		// The bytecode compiler already transforms its input. Preserve unminified source lines.
		const wrapped = await wrapBundle(bundlePath, runner, minify && !bytecode);
		if ("reason" in wrapped) {
			return wrapped.reason;
		}
		let launcher: string;
		if (!bytecode) {
			// The wrapper is already CommonJS. A second build would add Bun's no-cache marker.
			await writeFile(join(binDir, bundleName), wrapped.source);
			const buildKey = createHash("sha256").update(wrapped.source).digest("hex").slice(0, 16);
			launcher = codeCacheLauncherSource(command, bundleName, buildKey, wrapped);
		} else {
			const wrapper = join(workDir, "wrapper.js");
			await writeFile(wrapper, wrapped.source);
			const outdir = join(workDir, "out");
			const metafile = join(workDir, "meta.json");
			try {
				await runBuildProcess(
					runner,
					[
						"build",
						"--target",
						"bun",
						"--format",
						"cjs",
						"--bytecode",
						"--outdir",
						outdir,
						"--entry-naming",
						bundleName,
						`--metafile=${metafile}`,
						// Whatever the bundle still imports is loaded at run time, as the plain bundle loads it.
						"--external=*",
						...(minify ? ["--minify"] : []),
						wrapper,
					],
					outfile,
					workDir,
				);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				return `Bun did not compile it to bytecode (${message.split("\n").slice(1).join(" ").trim()})`;
			}
			const meta = parseJsonText(await readFile(metafile, "utf8"));
			if (
				!isJsonObject(meta) ||
				!isJsonObject(meta.inputs) ||
				Object.keys(meta.inputs).length !== 1
			) {
				return "the bytecode build bundled more than the bundle itself";
			}
			const outputs = (await readdir(outdir)).toSorted();
			if (outputs.join() !== shipped.join()) {
				return `Bun wrote ${outputs.join(", ")} instead of ${shipped.join(" and ")}`;
			}
			const built = await readFile(join(outdir, bundleName), "utf8");
			if (!built.startsWith("// @bun @bytecode @bun-cjs\n")) {
				return "Bun's bytecode build does not start with its // @bun @bytecode @bun-cjs line";
			}
			for (const name of outputs) {
				await rename(join(outdir, name), join(binDir, name));
			}
			launcher = bytecodeLauncherSource(bundleName, wrapped);
		}
		const launcherEntry = join(workDir, "launcher.js");
		await writeFile(launcherEntry, launcher);
		await buildLauncher(launcherEntry);
		installed = true;
		return undefined;
	} finally {
		if (!installed) {
			await Promise.all(shipped.map((name) => rm(join(binDir, name), { force: true })));
		}
		await rm(workDir, { recursive: true, force: true });
	}
}

/** Both launchers compute the specifier, so that bundling a launcher leaves its file out. */
function bytecodeLauncherSource(bundleName: string, { imports, args }: WrappedBundle): string {
	return `${imports}await import.meta.require(import.meta.dir + ${JSON.stringify(`/${bundleName}`)})(${args});\n`;
}

/**
 * Bun's own compile cache (`module.enableCompileCache`) keeps the bundle's bytecode. Bun owns its
 * format: it stores a directory per Bun build, compares the whole source and a hash of the bytecode
 * on each read, and replaces a file atomically. It keeps every other module the process loads too.
 *
 * Writing the cache costs more than a launch saves, so a build's first launch only leaves a
 * directory named for it and the second turns the cache on.
 *
 * Bun caches only code it transpiles, and transpiles under the settings of whoever runs the CLI: a
 * `define` or a preloaded plugin would change the CLI, which the plain bundle, marked as Bun's own
 * output, is safe from. So any sign of such settings turns the cache off, without reading them, and
 * a launch without the cache compiles the file as it is. Nothing the cache does may stop a launch.
 */
function codeCacheLauncherSource(
	command: string,
	bundleName: string,
	buildKey: string,
	{ imports, args }: WrappedBundle,
): string {
	// In a function, so no name of the launcher's meets a binding the bundle imports.
	return `${imports}await (() => {
	const process = globalThis.process;
	const fs = process.getBuiltinModule("node:fs");
	const path = process.getBuiltinModule("node:path");
	const filename = path.join(import.meta.dir, ${JSON.stringify(bundleName)});
	try {
		if (enableCodeCache()) {
			const bundle = import.meta.require(filename);
			if (typeof bundle === "function") return bundle;
		}
	} catch {}
	const vm = process.getBuiltinModule("node:vm");
	const module = { exports: {} };
	// All on the first line, so every line of the file keeps its number.
	const source = "(function(exports, require, module) {" + fs.readFileSync(filename, "utf8") + "})";
	const script = new vm.Script(source, { filename, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
	script.runInThisContext()(module.exports, import.meta.require, module);
	return module.exports;

	function enableCodeCache() {
		if (process.env.NODE_DISABLE_COMPILE_CACHE !== undefined) return false;
		// Flags, a bunfig.toml, or a program or preload that ran first can change how Bun transpiles.
		// Bun 1.4.0 also lists the built-ins this file imports as loaded, by name.
		if (process.execArgv.length > 0 || process.env.BUN_OPTIONS !== undefined || fs.existsSync("bunfig.toml")) return false;
		if (!import.meta.main || Object.keys(import.meta.require.cache).some(path.isAbsolute)) return false;
		const opened = openCacheDirectory();
		if (opened === undefined) return false;
		const entry = opened.entry + ".bun";
		const build = path.join(entry, ${JSON.stringify(buildKey)});
		if (isPrivateDirectory(entry) === false) return false;
		const ready = isPrivateDirectory(build);
		if (ready === false) return false;
		if (ready) {
			// Bun never removes a module it cached. Start over when they pile up, once a day at most for a
			// CLI that loads this many.
			if (fs.readdirSync(build, { recursive: true }).length <= 1000) return process.getBuiltinModule("node:module").enableCompileCache(build).directory !== undefined;
			if (Date.now() - fs.lstatSync(build).mtimeMs < 86_400_000) return false;
		}
		fs.rmSync(entry, { recursive: true, force: true });
		fs.mkdirSync(build, { recursive: true, mode: 0o700 });
		pruneCacheDirectory(entry);
		return false;
	}
${cacheDirectorySource(command)}})()(${args});
`;
}
