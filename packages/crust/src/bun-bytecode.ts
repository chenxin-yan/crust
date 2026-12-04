import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { runProcess } from "@crustjs/utils/process";

import { runBuildProcess } from "./bundle.ts";
import {
	CODE_CACHE_DEFINE,
	CODE_CACHE_IMPORT_META,
	compileAsFunctionBody,
	scriptErrorReason,
} from "./code-cache.ts";
import type { BuildRunner } from "./compilers.ts";

const IDENTITY_TIMEOUT_MS = 30_000;
/** Where the launcher leaves its `import.meta` for the ESM form, which has its own. */
const IMPORT_META_GLOBAL = 'globalThis[Symbol.for("crust.importMeta")]';
const META = CODE_CACHE_IMPORT_META;
const META_URL = CODE_CACHE_DEFINE["import.meta.url"];

/**
 * Gives a Bun package bundle a bytecode build, behind a launcher at `outfile` that runs it only on
 * the Bun that compiled it; returns why it did not, leaving nothing of it beside `outfile`.
 *
 * `bun build --bytecode` without `--compile` writes CommonJS only, which has no top-level
 * `await`, so the bundle's body becomes the body of a strict async function:
 * - `buildBundle` bundles the entry, with the launcher's members of `import.meta` read from a
 *   parameter ({@link CODE_CACHE_DEFINE}), to the path it is given, and returns its number of
 *   chunk files. A split bundle is refused. Bun keeps built-in imports static for its own target, so a bundle with one is refused below.
 * - The body must parse as an async arrow in a class field initializer
 *   ({@link compileAsFunctionBody}, the code cache's check too), which rejects what differs
 *   inside a function: `import` and `export` declarations, `import.meta`, and a top-level
 *   `arguments`. Bun has already resolved `this`, `require`, `module` and `__dirname`.
 * - `_<name>.bytecode.js` exports that function, and `_<name>.bytecode.js.jsc` is its bytecode.
 *   Nothing may edit either afterwards: the bytecode is valid for that text only.
 * - `_<name>.esm.js` is the same body at module top level, reading the launcher's `import.meta`.
 * - `buildLauncher` bundles the launcher source at the path it is given to `outfile`, so a
 *   precomputed-output check imported first runs before the launcher reads either form.
 *
 * The launcher passes its own `import.meta` to either form, so `url` and `dir` are the bundle's
 * own. Bun folds a dependency's `import.meta.main` to `false` and leaves the entry's in place,
 * which the body check then refuses. It loads the bytecode build only when `Bun.version` and `Bun.revision` are the
 * compiler's; any other Bun, or a bytecode build that fails to load, runs the ESM form. Bun
 * itself parses the source when the `.jsc` file is missing or does not match it.
 */
export async function installBytecodeLauncher(
	outfile: string,
	minify: boolean,
	runner: BuildRunner,
	buildBundle: (bundlePath: string) => Promise<number>,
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
		const chunks = await buildBundle(bundlePath);
		if (chunks > 0) {
			return `crust.lazy splits the bundle into ${chunks} chunk file(s)`;
		}
		const output = (await readFile(bundlePath, "utf8")).replace(/^#![^\n]*\n/, "");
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
		await writeFile(
			join(binDir, esmName),
			`// @bun\nconst ${META}=${IMPORT_META_GLOBAL},${META_URL}=${META}.url;${body}`,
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
	${IMPORT_META_GLOBAL} = meta;
	await import(new URL(${JSON.stringify(`./${esmName}`)}, meta.url).href);
}
`;
}
