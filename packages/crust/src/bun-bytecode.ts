import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { parse } from "acorn";

import { runBuildProcess } from "./bundle.ts";
import {
	compileAsFunctionBody,
	readImportMetaFromLauncher,
	scriptErrorReason,
} from "./code-cache.ts";
import { readBunBuiltins } from "./compilers.ts";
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
 * The bundle Bun wrote at `bundlePath` as a function its launcher calls, or why it cannot be one
 * ({@link compileAsFunctionBody}). The function takes the launcher's `import.meta` and the bindings
 * of the bundle's static imports of Bun's built-ins, which the launcher imports: only a real import
 * gives a built-in's default export and namespace, and fails before any code runs when an export is
 * missing. An import of a package stays where it is and fails to compile, since its bindings can
 * change after the launcher has read them.
 */
async function wrapBundle(
	bundlePath: string,
	runner: BuildRunner,
): Promise<WrappedBundle | { reason: string }> {
	const read = readImportMetaFromLauncher(await readFile(bundlePath, "utf8"));
	if ("reason" in read) {
		return read;
	}
	const output = read.code.replace(/^#![^\n]*\n/, "");
	if (!output.startsWith("// @bun\n")) {
		return { reason: "Bun did not mark the bundle as Bun code (// @bun)" };
	}
	let body = output.slice("// @bun\n".length);
	const imports: Array<string> = [];
	const names: Array<string> = [];
	// Bun writes no static import without this keyword; acorn decides whether it is one.
	if (body.includes("import")) {
		const declarations = parse(body, { ecmaVersion: "latest", sourceType: "module" }).body.filter(
			(node) => node.type === "ImportDeclaration",
		);
		const specifiers = new Set(declarations.map(({ source }) => String(source.value)));
		const builtins =
			specifiers.size === 0
				? specifiers
				: await readBunBuiltins(runner, dirname(bundlePath), [...specifiers]);
		// Last first, so the positions of the ones before stay right.
		for (const { source, specifiers: bindings, start, end } of declarations.toReversed()) {
			if (builtins.has(String(source.value))) {
				imports.unshift(body.slice(start, end));
				names.unshift(...bindings.map(({ local }) => local.name));
				body = body.slice(0, start) + body.slice(end);
			}
		}
	}
	// The bindings of a built-in change only through this call.
	if (names.length > 0 && output.includes("syncBuiltinESMExports")) {
		return { reason: "it updates the built-ins it imports with syncBuiltinESMExports" };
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

/**
 * Compiles the bundle to bytecode as a function that takes the launcher's `import.meta`
 * ({@link wrapBundle}). Bun checks the bytecode against its own version and the source on each load
 * and compiles the source when they do not match, so any other Bun runs the same file.
 */
export async function installBytecodeLauncher(
	outfile: string,
	minify: boolean,
	runner: BuildRunner,
	buildBundle: (bundlePath: string) => Promise<void>,
	buildLauncher: (launcherEntry: string) => Promise<void>,
): Promise<string | undefined> {
	const binDir = dirname(outfile);
	// No command name starts with `_`, so this cannot replace another command's bundle.
	const bytecodeName = `_${basename(outfile, ".js")}.bytecode.js`;
	const shipped = [bytecodeName, `${bytecodeName}.jsc`].map((name) => join(binDir, name));
	const workDir = await mkdtemp(join(binDir, ".crust-bytecode-"));
	// Also clears what an earlier build of this bundle installed, for any return but success.
	let installed = false;
	try {
		const bundlePath = join(workDir, basename(outfile));
		await buildBundle(bundlePath);
		const wrapped = await wrapBundle(bundlePath, runner);
		if ("reason" in wrapped) {
			return wrapped.reason;
		}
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
		const launcherEntry = join(workDir, "launcher.js");
		await writeFile(launcherEntry, launcherSource(bytecodeName, wrapped));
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
 * The bin of a Bun package with bytecode. The specifier is computed so that bundling the launcher
 * leaves the bytecode file out.
 */
function launcherSource(bytecodeName: string, { imports, args }: WrappedBundle): string {
	return `${imports}await import.meta.require(import.meta.dir + ${JSON.stringify(`/${bytecodeName}`)})(${args});\n`;
}
