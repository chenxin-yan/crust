import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Script } from "node:vm";

import { parse } from "acorn";
import type { AnyNode, ImportDeclaration, Program } from "acorn";

import { NODE_BUILTIN_MODULES } from "./node-builtins.ts";

const isNode = (value: unknown): value is AnyNode =>
	typeof value === "object" &&
	value !== null &&
	"type" in value &&
	typeof value.type === "string" &&
	"start" in value;

function uniqueName(names: ReadonlySet<string>, base: string): string {
	let name = base;
	for (let suffix = 1; names.has(name); suffix++) {
		name = base + suffix;
	}
	return name;
}

// Acorn must check for direct eval and choose an unused parameter name in these bundles.
// Identifiers can spell letters and "_" with Unicode escapes. Ignore e.g. ANSI and emoji escapes.
export function needsBindingCheck(code: string): boolean {
	return /\beval\b|__crustImportMeta|\\u(?:\{0*[0-7][\da-fA-F]\}|00(?:[46][1-9A-Fa-f]|5[\dAaFf]|7[\dAa]))/.test(
		code,
	);
}

/**
 * Whether `callee` is `eval` or `Function` by name: bare, `(0, eval)`, a member such as
 * `globalThis.Function`, or the `call` or `apply` of one.
 */
function generatesCode(callee: AnyNode | undefined): boolean {
	if (callee?.type === "SequenceExpression") {
		return generatesCode(callee.expressions.at(-1));
	}
	if (callee?.type === "ChainExpression") {
		return generatesCode(callee.expression);
	}
	const name = callee?.type === "MemberExpression" ? callee.property : callee;
	const key =
		name?.type === "Identifier" ? name.name : name?.type === "Literal" ? name.value : undefined;
	if (callee?.type === "MemberExpression" && (key === "call" || key === "apply")) {
		return generatesCode(callee.object);
	}
	return key === "eval" || key === "Function";
}

function rewriteLauncherSyntax(
	code: string,
	target: "node" | "bun",
):
	| {
			code: string;
			metaName: string;
			importName: string | undefined;
			imports: Array<ImportDeclaration>;
	  }
	| { reason: string } {
	const imports: Array<ImportDeclaration> = [];
	if (!code.includes("import") && !needsBindingCheck(code)) {
		return { code, metaName: "__crustImportMeta", importName: undefined, imports };
	}
	let program: Program;
	try {
		program = parse(code, { ecmaVersion: "latest", sourceType: "module" });
	} catch (error) {
		return {
			reason: `acorn cannot parse it (${error instanceof Error ? error.message : String(error)})`,
		};
	}
	// Acorn decodes escapes in identifiers, and sees imports even across comments.
	const names = new Set<string>();
	const edits: Array<
		Extract<AnyNode, { type: "MetaProperty" | "ImportExpression" | "ImportDeclaration" }>
	> = [];
	const pending: Array<AnyNode> = [program];
	for (let node = pending.pop(); node; node = pending.pop()) {
		if (node.type === "Identifier") {
			names.add(node.name);
			continue;
		} else if (node.type === "Literal") {
			continue;
		} else if (node.type === "MetaProperty" && node.meta.name === "import") {
			edits.push(node);
			continue;
		} else if (
			(target === "node" && node.type === "ImportExpression") ||
			(target === "bun" && node.type === "ImportDeclaration")
		) {
			edits.push(node);
		} else if (
			node.type === "CallExpression" &&
			!node.optional &&
			node.callee.type === "Identifier" &&
			node.callee.name === "eval"
		) {
			// Its code reads the scope it is in, where a module has no arguments or launcher parameter.
			return { reason: "it calls eval directly" };
		} else if (
			target === "node" &&
			(node.type === "CallExpression" || node.type === "NewExpression") &&
			generatesCode(node.callee) &&
			// The code is in a string, where an escape such as \n can come right before the keyword.
			/(?:\b|\\[nrt])import\b/.test(code.slice(node.callee.end, node.end))
		) {
			// Node imports from such code only through a loader that prints an experimental warning,
			// which the plain bundle does not.
			return { reason: "it passes an import to eval or Function" };
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) {
				for (const child of value) {
					if (isNode(child)) {
						pending.push(child);
					}
				}
			} else if (isNode(value)) {
				pending.push(value);
			}
		}
	}
	const metaName = uniqueName(names, "__crustImportMeta");
	let importName: string | undefined;
	let rewritten = "";
	let offset = 0;
	for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
		rewritten += code.slice(offset, edit.start);
		if (edit.type === "ImportDeclaration") {
			// Only Bun can move static imports to the launcher. Their offsets refer to the
			// original bundle, even after an earlier import.meta has changed length.
			imports.push(edit);
			rewritten += ";";
			offset = edit.end;
		} else if (edit.type === "ImportExpression") {
			// Replace only the keyword: the arguments can contain further imports.
			importName ??= uniqueName(names, "__crustImport");
			rewritten += importName;
			offset = edit.start + "import".length;
		} else {
			rewritten += metaName;
			offset = edit.end;
		}
	}
	return { code: rewritten + code.slice(offset), metaName, importName, imports };
}

/**
 * `code`, a one-file bundle as Bun wrote it, with every `import.meta` in it (not a string or a
 * comment that mentions it) read from the launcher's, or why not. The function the bundle runs in
 * takes the launcher's `import.meta` as `name`, `__crustImportMeta` with the first number that
 * makes it an unused identifier, so no binding of the bundle hides it. Static imports are returned
 * separately for the Bun launcher, in source order.
 *
 * Each read keeps the value it has in the plain bundle, which is the same output of Bun:
 * - Bun has already resolved what it resolves per module (it folds an imported module's
 *   `import.meta.main` to `false` and lowers the Node entry's itself), so every `import.meta`
 *   left is the bundle file's, whichever module it came from: one object.
 * - The launcher is installed at the plain bundle's path and loaded as it would be, as the
 *   program or imported by one, so its `import.meta` is the same in every member: `url`,
 *   `filename`, `dirname`, `resolve`, `main`, and Bun's `dir`, `path`, `file`, `require` and
 *   `env`.
 */
export function readImportMetaFromLauncher(
	code: string,
): { code: string; name: string; imports: Array<ImportDeclaration> } | { reason: string } {
	const rewritten = rewriteLauncherSyntax(code, "bun");
	if ("reason" in rewritten) {
		return rewritten;
	}
	return { code: rewritten.code, name: rewritten.metaName, imports: rewritten.imports };
}

/**
 * Specifiers a code cache script reads through `process.getBuiltinModule`: Node's built-ins
 * ({@link NODE_BUILTIN_MODULES}), bare or with `node:`, except `module`. It stays an import: Bun
 * places its createRequire helper, which imports it, ahead of a module the plugin answers, so the
 * helper would read it before it is defined; such a bundle falls back.
 */
export const NODE_BUILTIN_FILTER = `^(?:${[...NODE_BUILTIN_MODULES]
	.flatMap((name) =>
		name === "module"
			? []
			: [name.startsWith("node:") ? RegExp.escape(name) : `(?:node:)?${RegExp.escape(name)}`],
	)
	.join("|")})$`;

/**
 * The bundle (without its shebang) as the body of a function a `vm.Script` returns, or why it
 * cannot be one. A static `import` or `export` (a Node built-in, a `crust.external` package, an export of the
 * entry) and a top-level `arguments` fail to compile as a script ({@link compileAsFunctionBody});
 * every `import.meta` is read from the launcher's ({@link readImportMetaFromLauncher}), and every
 * dynamic `import()` expression is rewritten on the syntax tree to a launcher-provided helper so
 * specifier resolution stays relative to the launcher's module URL without triggering Node's
 * experimental `vm.Script` module loader.
 *
 * The `createRequire` import Bun puts first for its `require` helper becomes a read of
 * `node:module` through `process.getBuiltinModule`: first in the file, it cannot be inside a
 * string, and it runs before any code, as the import would.
 */
export function toScriptBody(
	output: string,
): { body: string; hasDynamicImport: boolean } | { reason: string } {
	const bundled = output.replace(
		/^import\s*\{\s*createRequire(?:\s+as\s+([\w$]+))?\s*\}\s*from\s*"node:module";/,
		(_, name: string | undefined) =>
			`const{createRequire:${name ?? "createRequire"}}=process.getBuiltinModule("node:module");`,
	);
	const read = rewriteLauncherSyntax(bundled, "node");
	if ("reason" in read) {
		return read;
	}
	const { code } = read;
	const params =
		read.importName === undefined ? read.metaName : `${read.metaName},${read.importName}`;
	// A function, not an arrow, so top-level `this` stays undefined as in a module. Async, so a
	// top-level await still works. On the first line, so every line of the bundle keeps its number.
	const body = `"use strict";(async function(${params}){\n${code}\n})`;
	try {
		// oxlint-disable-next-line eslint/no-new -- node:vm compiles only through this constructor, which throws on code V8 cannot parse
		new Script(body);
		compileAsFunctionBody(code);
	} catch (error) {
		return { reason: scriptErrorReason(code, error) };
	}
	return { body, hasDynamicImport: read.importName !== undefined };
}

/**
 * Compiles `code` as the body of an async arrow in a class field initializer, which throws where
 * the bundle cannot run inside a function as it runs at a module's top level: an `import` or
 * `export` declaration, an `import.meta`, and a top-level `arguments`, which a module does not
 * have but a function does (a class field initializer rejects it where the function would read
 * it).
 */
export function compileAsFunctionBody(code: string): void {
	// oxlint-disable-next-line eslint/no-new -- node:vm compiles only through this constructor, which throws on code V8 cannot parse
	new Script(`"use strict";(class{static f=async()=>{\n${code}\n}})`);
}

/**
 * Why the bundle `output` failed to compile as a function body with `error`. Only names the
 * reason; failing to compile is what decides.
 */
export function scriptErrorReason(output: string, error: unknown): string {
	const staticImport = /(?:^|[;}\n])\s*import\s*(?:[\w$*{][^;]*?from\s*)?["']([^"']+)["']/.exec(
		output,
	);
	if (staticImport !== null) {
		return `it imports ${staticImport[1]} statically`;
	}
	if (/(?:^|[;}\n])\s*export\s*[\w$*{]/.test(output)) {
		return "its entry has exports";
	}
	return `it does not compile as a script (${error instanceof Error ? error.message : String(error)})`;
}

/**
 * Turns the Node package bundle at `outfile` into a launcher and the bundle it runs, `_<name>.js`
 * beside it, when the bundle can be a script body ({@link toScriptBody}); otherwise leaves the
 * bundle as it is and returns the reason. `buildLauncher` bundles the launcher source at the
 * path it is given to `outfile`.
 */
export async function installCodeCacheLauncher(
	outfile: string,
	buildLauncher: (launcherEntry: string) => Promise<void>,
): Promise<string | undefined> {
	const bundleName = `_${basename(outfile)}`;
	const bundlePath = join(dirname(outfile), bundleName);
	const script = toScriptBody((await readFile(outfile, "utf8")).replace(/^#![^\n]*\n/, ""));
	if ("reason" in script) {
		await rm(bundlePath, { force: true });
		return script.reason;
	}
	await writeFile(bundlePath, script.body);
	const buildKey = createHash("sha256").update(script.body).digest("hex").slice(0, 16);
	const launcherEntry = join(dirname(outfile), `.${basename(outfile, ".js")}.launcher.js`);
	await writeFile(
		launcherEntry,
		codeCacheLauncherSource(
			basename(outfile, ".js"),
			bundleName,
			buildKey,
			script.hasDynamicImport,
		),
	);
	try {
		await buildLauncher(launcherEntry);
	} finally {
		await rm(launcherEntry, { force: true });
	}
	return undefined;
}

/**
 * What the Node and Bun launchers share: where a user's caches are, which directories to trust, and
 * when an entry goes. Reads the launcher's `fs`, `path` and `filename`.
 */
export const cacheDirectorySource = (command: string): string => `
// Whether \`dir\` is a directory, not a link to one, that only this user can write to; undefined
// when nothing is there.
function isPrivateDirectory(dir) {
	// Without throwing: a thrown fs error costs more than the call.
	const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
	return stat && stat.isDirectory() && (process.platform === "win32" || (stat.uid === process.getuid() && (stat.mode & 0o022) === 0));
}

// The path of this bundle's entry in the user's private cache directory, and whether that was just
// created; undefined where there is no directory to trust.
function openCacheDirectory() {
	const full = (dir) => dir !== undefined && path.isAbsolute(dir) && (path.sep === "/" || path.parse(dir).root.length > 1);
	const windows = process.platform === "win32";
	const configured = process.env[windows ? "LOCALAPPDATA" : "XDG_CACHE_HOME"];
	const home = full(configured) ? undefined : process.getBuiltinModule("node:os").homedir();
	const base = home === undefined ? configured : full(home) ? path.join(home, ...(windows ? ["AppData", "Local"] : [".cache"])) : undefined;
	if (base === undefined) return;
	const dir = path.join(base, "crust-code-cache", ...(windows ? ["Cache"] : []));
	const found = isPrivateDirectory(dir);
	if (found === undefined) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	if (!(found ?? isPrivateDirectory(dir))) return;
	let hash = 0x811c9dc5;
	for (let i = 0; i < filename.length; i++) hash = Math.imul(hash ^ filename.charCodeAt(i), 0x01000193);
	return { created: found === undefined, entry: path.join(dir, ${JSON.stringify(`${command}-`)} + (hash >>> 0).toString(16)) };
}

// Removes the entries other than \`kept\` written over 30 days ago, on the first call of a day: a
// Node bundle's file or its temporary file, a Bun bundle's directory, and nothing else.
function pruneCacheDirectory(kept) {
	try {
		const dir = path.dirname(kept);
		const now = Date.now();
		const day = 86_400_000;
		const today = Math.floor(now / day);
		// Only one writer claims the sweep. A killed writer cannot block tomorrow's.
		fs.writeFileSync(path.join(dir, today + ".prune"), "", { flag: "wx", mode: 0o600 });
		const stale = now - 30 * day;
		for (const name of fs.readdirSync(dir)) {
			const entry = path.join(dir, name);
			try {
				const stamp = /^(\\d+)\\.prune$/.exec(name);
				if (stamp) {
					if (Number(stamp[1]) < today) fs.unlinkSync(entry);
					continue;
				}
				const own = /-[0-9a-f]{1,8}(\\.bun|\\.\\d+-[0-9a-z]+\\.tmp)?$/.exec(name);
				if (own === null || entry === kept) continue;
				const stat = fs.lstatSync(entry);
				if (stat.mtimeMs >= stale) continue;
				if (own[1] === ".bun") {
					if (stat.isDirectory()) fs.rmSync(entry, { recursive: true });
				} else if (stat.isFile()) fs.unlinkSync(entry);
			} catch {}
		}
	} catch {}
}
`;

/**
 * V8's module cache misses functions compiled during execution. Save the script cache
 * on exit, starting on the second run so one-shot commands only pay for a header.
 * V8 trusts cached bytes: require a private directory and two identical payload copies.
 * A stale header, rejected payload or IO failure must never prevent normal startup.
 */
function codeCacheLauncherSource(
	command: string,
	bundleName: string,
	buildKey: string,
	hasDynamicImport: boolean,
): string {
	const invoke = hasDynamicImport
		? "await script.runInThisContext()(import.meta, (specifier, options) => (options === undefined ? import(specifier) : import(specifier, options)));"
		: "await script.runInThisContext()(import.meta);";
	return `const fs = process.getBuiltinModule("node:fs");
const path = process.getBuiltinModule("node:path");
const filename = path.join(import.meta.dirname, ${JSON.stringify(bundleName)});
const useCache = process.versions.bun === undefined && process.env.NODE_DISABLE_COMPILE_CACHE === undefined;
const before = useCache ? fs.statSync(filename) : undefined;
// By path, which Node reads faster than through a descriptor.
const source = fs.readFileSync(filename, "utf8");
let cache;
if (useCache) {
	try {
		// The cache is keyed to the file's identity, so it must be the file that was read.
		const after = fs.statSync(filename);
		if (after.ino === before.ino && after.size === before.size && after.ctimeMs === before.ctimeMs) cache = openCodeCache(after);
	} catch {}
}
// Lets Node resolve an import() in code the bundle generates in a way the build did not see, rather
// than fail with ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING. Node warns when such an import() runs, and
// only then.
const vm = process.getBuiltinModule("node:vm");
const script = new vm.Script(source, { filename, cachedData: cache?.data, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
if (cache?.write || (cache?.data !== undefined && script.cachedDataRejected)) {
	process.once("exit", () => {
		try {
			writeCodeCache(cache, script.createCachedData());
		} catch {}
	});
}
${invoke}

function openCodeCache(stat) {
	const opened = openCacheDirectory();
	if (opened === undefined) return;
	const file = opened.entry;
	const header = \`crust-code-cache ${buildKey} \${process.version} \${process.arch} \${stat.ino} \${stat.size} \${stat.ctimeMs}\\n\`;
	let data;
	try {
		if (!opened.created) data = fs.readFileSync(file);
	} catch {}
	const cache = { file, header, data: undefined, write: false };
	if (data === undefined || data.toString("latin1", 0, header.length) !== header) {
		writeCodeCache(cache);
		return cache;
	}
	const half = (data.length - header.length) / 2;
	if (half > 0 && Number.isInteger(half) && data.subarray(header.length, header.length + half).equals(data.subarray(header.length + half))) {
		cache.data = data.subarray(header.length + half);
	} else {
		cache.write = true;
	}
	return cache;
}

function writeCodeCache({ file, header }, payload) {
	const temporary = \`\${file}.\${process.pid}-\${Math.random().toString(36).slice(2)}.tmp\`;
	try {
		const fd = fs.openSync(temporary, "wx", 0o600);
		try {
			fs.writeFileSync(fd, payload === undefined ? header : Buffer.concat([Buffer.from(header, "latin1"), payload, payload]));
			if (payload !== undefined) fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
		fs.renameSync(temporary, file);
	} catch {
		fs.rmSync(temporary, { force: true });
		return;
	}
	if (payload !== undefined) pruneCacheDirectory(file);
}
${cacheDirectorySource(command)}`;
}
