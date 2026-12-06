import { mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { SourceMap } from "node:module";
import { basename, dirname, join, resolve } from "node:path";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import { runProcess } from "@crustjs/utils/process";
import { parse } from "acorn";
import type { AnyNode, Program } from "acorn";

import { runBuildProcess } from "./bundle.ts";
import {
	CODE_CACHE_DEFINE,
	CODE_CACHE_IMPORT_META,
	compileAsFunctionBody,
	scriptErrorReason,
} from "./code-cache.ts";
import type { BuildRunner } from "./compilers.ts";
import { isNode } from "./lazy-commands.ts";

const IDENTITY_TIMEOUT_MS = 30_000;
/**
 * Where each launcher leaves its `import.meta` for the ESM form, which has its own: a `Map` under
 * the form's URL, which the form reads and deletes at its first statement. Not a function the form
 * exports, as the bytecode form does: JSC parses a function's body when it parses the module and
 * again when the function first runs, which cost the ESM form of a 30-command CLI 1.6 M
 * instructions per run (Bun 1.4.4, 61.76 against 60.13).
 */
const LAUNCHER_META = 'globalThis[Symbol.for("crust.importMeta")]';
const META = CODE_CACHE_IMPORT_META;
const META_URL = CODE_CACHE_DEFINE["import.meta.url"];
/** The inline source map Bun appends to a bundle, after its debug ID. */
const INLINE_SOURCE_MAP =
	/\n(?:\/\/# debugId=[0-9A-Fa-f]+\n)?\/\/# sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)\n?$/;

/**
 * Gives a Bun package bundle a bytecode build, behind a launcher at `outfile` that runs it only on
 * the Bun that compiled it; returns why it did not, leaving nothing of it beside `outfile`.
 *
 * `bun build --bytecode` without `--compile` writes CommonJS only, which has no top-level
 * `await`, so the bundle's body becomes the body of a strict async function:
 * - `buildBundle` bundles `entry`, with the launcher's members of `import.meta` read from a
 *   parameter ({@link CODE_CACHE_DEFINE}) and an inline source map whose sources are relative to
 *   `cwd`, to the path it is given. The entry's `import.meta.main` is read from the launcher too
 *   ({@link readEntryMainFromLauncher}). Bun keeps built-in imports static for its own target,
 *   so a bundle with one is refused below.
 * - The body must parse as an async arrow in a class field initializer
 *   ({@link compileAsFunctionBody}, the code cache's check too), which rejects what differs
 *   inside a function: `import` and `export` declarations, `import.meta`, and a top-level
 *   `arguments`. Bun has already resolved `this`, `require`, `module` and `__dirname`.
 * - `_<name>.bytecode.js` exports that function, and `_<name>.bytecode.js.jsc` is its bytecode.
 *   Nothing may edit either afterwards: the bytecode is valid for that text only. Its build marks
 *   every import external, so an `import()` the bundle left for run time (a `crust.external`
 *   package, a built-in) stays one, resolved from `bin/` as the plain bundle's is.
 * - `_<name>.esm.js` is the same body at module top level, reading the launcher's `import.meta`
 *   ({@link LAUNCHER_META}); imported other than by its launcher, it throws.
 * - `buildLauncher` bundles the launcher source at the path it is given to `outfile`, so a
 *   precomputed-output check imported first runs before the launcher reads either form.
 *
 * The launcher passes its own `import.meta` to either form, so `url`, `dir` and the entry's
 * `main` are the bundle's own. It loads the bytecode build only when `Bun.version` and
 * `Bun.revision` are the compiler's; any other Bun, or a bytecode build that fails to load, runs
 * the ESM form. Bun itself parses the source when the `.jsc` file is missing or does not match it.
 */
export async function installBytecodeLauncher(
	outfile: string,
	entry: string,
	cwd: string,
	minify: boolean,
	runner: BuildRunner,
	buildBundle: (bundlePath: string) => Promise<void>,
	buildLauncher: (launcherEntry: string) => Promise<void>,
): Promise<string | undefined> {
	const binDir = dirname(outfile);
	const stem = basename(outfile, ".js");
	// No command name starts with `_`, so these cannot replace another command's bundle.
	const bytecodeName = `_${stem}.bytecode.js`;
	const esmName = `_${stem}.esm.js`;
	const shipped = [bytecodeName, `${bytecodeName}.jsc`, esmName].map((name) => join(binDir, name));
	const workDir = await mkdtemp(join(binDir, ".crust-bytecode-"));
	// Also clears what an earlier build of this bundle installed, for any return but success.
	let installed = false;
	try {
		// In the directory the bytecode build runs in, where a version manager picks the same Bun.
		const identity = await runProcess(
			runner.command,
			["-e", 'process.stdout.write(Bun.version + "+" + Bun.revision)'],
			{ env: runner.env, cwd: workDir, timeout: IDENTITY_TIMEOUT_MS },
		).catch(() => undefined);
		if (identity?.exitCode !== 0 || !/^\d+\.\d+\.\d+\S*\+[0-9a-f]+$/.test(identity.stdout)) {
			return `could not read the version of the Bun that compiles it (${runner.command})`;
		}
		const bundlePath = join(workDir, basename(outfile));
		await buildBundle(bundlePath);
		const mapped = await readFile(bundlePath, "utf8");
		const sourceMap = INLINE_SOURCE_MAP.exec(mapped);
		if (sourceMap === null) {
			return "Bun did not append the bundle's inline source map";
		}
		const read = readEntryMainFromLauncher(
			mapped.slice(0, sourceMap.index),
			sourceMap[1] ?? "",
			await realpath(entry),
			await realpath(cwd),
		);
		if ("reason" in read) {
			return read.reason;
		}
		const output = read.code.replace(/^#![^\n]*\n/, "");
		if (!output.startsWith("// @bun\n")) {
			return "Bun did not mark the bundle as Bun code (// @bun)";
		}
		const body = output.slice("// @bun\n".length);
		try {
			compileAsFunctionBody(body);
		} catch (error) {
			return scriptErrorReason(body, error);
		}
		const wrapper = join(workDir, "wrapper.js");
		await writeFile(
			wrapper,
			`"use strict";\nmodule.exports = async function (${META}, ${META_URL}) {\n${body}\n};\n`,
		);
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
					bytecodeName,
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
		if (outputs.join() !== `${bytecodeName},${bytecodeName}.jsc`) {
			return `Bun wrote ${outputs.join(", ")} instead of ${bytecodeName} and its .jsc file`;
		}
		if (
			!(await readFile(join(outdir, bytecodeName), "utf8")).startsWith(
				"// @bun @bytecode @bun-cjs\n",
			)
		) {
			return "Bun's bytecode build does not start with its // @bun @bytecode @bun-cjs line";
		}
		for (const name of outputs) {
			await rename(join(outdir, name), join(binDir, name));
		}
		const notLaunched = `${esmName} runs only through its launcher: run or import ${basename(outfile)} instead`;
		await writeFile(
			join(binDir, esmName),
			`// @bun\nconst ${META}=${LAUNCHER_META}?.get(import.meta.url);if(${META}===undefined)throw new Error(${JSON.stringify(notLaunched)});${LAUNCHER_META}.delete(import.meta.url);const ${META_URL}=${META}.url;${body}`,
		);
		const launcherEntry = join(workDir, "launcher.js");
		await writeFile(launcherEntry, launcherSource(identity.stdout, bytecodeName, esmName));
		await buildLauncher(launcherEntry);
		installed = true;
		return undefined;
	} finally {
		if (!installed) {
			await Promise.all(shipped.map((path) => rm(path, { force: true })));
		}
		await rm(workDir, { recursive: true, force: true });
	}
}

/**
 * `code`, Bun's bundle of `entry`, with each `import.meta.main` left in it read from the launcher's
 * `import.meta`, or why not. Bun folds every other module's `import.meta.main` to `false`, as in
 * the plain bundle, and leaves the entry's, which the launcher's answers as the plain bundle's
 * would. That holds for the entry's only, so the bundle's source map (`map`, base64, with sources
 * relative to `cwd`) must place each one in `entry`, at its exact position; any other refuses
 * the bytecode build. Any other `import.meta` stays, for the body check to refuse.
 */
export function readEntryMainFromLauncher(
	code: string,
	map: string,
	entry: string,
	cwd: string,
): { code: string } | { reason: string } {
	if (!code.includes("import.meta")) {
		return { code };
	}
	let program: Program;
	try {
		program = parse(code, { ecmaVersion: "latest", sourceType: "module", locations: true });
	} catch (error) {
		return {
			reason: `acorn cannot parse it (${error instanceof Error ? error.message : String(error)})`,
		};
	}
	const payload = parseJsonText(Buffer.from(map, "base64").toString("utf8"));
	if (
		!isJsonObject(payload) ||
		!isStringArray(payload.sources) ||
		typeof payload.mappings !== "string"
	) {
		return { reason: "Bun's source map of the bundle has no sources or mappings" };
	}
	const sources = new SourceMap({
		version: 3,
		file: "",
		sourceRoot: "",
		names: [],
		sourcesContent: [],
		sources: payload.sources,
		mappings: payload.mappings,
	});
	const metas: Array<AnyNode> = [];
	let stray: string | undefined;
	const visit = (node: AnyNode) => {
		if (
			node.type === "MemberExpression" &&
			node.object.type === "MetaProperty" &&
			node.object.meta.name === "import" &&
			!node.computed &&
			node.property.type === "Identifier" &&
			node.property.name === "main"
		) {
			const { line = 0, column = 0 } = node.object.loc?.start ?? {};
			const mapping = sources.findEntry(line - 1, column);
			if (
				!("originalSource" in mapping) ||
				mapping.generatedLine !== line - 1 ||
				mapping.generatedColumn !== column ||
				resolve(cwd, mapping.originalSource) !== entry
			) {
				stray ??= `${line}:${column + 1}`;
			}
			metas.push(node.object);
		}
		for (const value of Object.values(node)) {
			for (const child of Array.isArray(value) ? value : [value]) {
				if (isNode(child)) {
					visit(child);
				}
			}
		}
	};
	visit(program);
	if (stray !== undefined) {
		return {
			reason: `its source map does not place the import.meta.main at ${stray} in its entry`,
		};
	}
	let rewritten = code;
	for (const meta of metas.toSorted((a, b) => b.start - a.start)) {
		rewritten = `${rewritten.slice(0, meta.start)}${META}${rewritten.slice(meta.end)}`;
	}
	return { code: rewritten };
}

/**
 * The bin of a Bun package with bytecode. A loading failure of the bytecode build (only its
 * `module.exports` assignment runs) sends the run to the ESM form, never an error of the app.
 * Specifiers are computed so that bundling the launcher leaves both forms out.
 */
function launcherSource(identity: string, bytecodeName: string, esmName: string): string {
	return `const meta = import.meta;
let run;
if (\`\${Bun.version}+\${Bun.revision}\` === ${JSON.stringify(identity)}) {
	try {
		run = meta.require(meta.dir + ${JSON.stringify(`/${bytecodeName}`)});
	} catch {}
}
if (typeof run === "function") {
	await run(meta, meta.url);
} else {
	// With the launcher's query, so each instance of it imports its own instance of the form; relative,
	// since Bun drops the query of a file URL it imports.
	const form = ${JSON.stringify(`./${esmName}`)} + new URL(meta.url).search;
	(${LAUNCHER_META} ??= new Map()).set(new URL(form, meta.url).href, meta);
	await import(form);
}
`;
}
