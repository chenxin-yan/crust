import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Script } from "node:vm";

import { buildCommandDocumentation } from "@crustjs/core/tooling";
import type { CommandSnapshot } from "@crustjs/core/tooling";
import { parse } from "acorn";
import type { AnyNode, Program } from "acorn";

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

// A negative filter only: Acorn still decides every rewrite and ambiguous case.
function needsSyntaxTree(code: string, rewriteDynamicImport: boolean): boolean {
	// The import keyword cannot be escaped. Identifiers and quoted keys can be.
	if (
		code.includes("import") ||
		code.includes("__crustImportMeta") ||
		code.includes(String.raw`\u{`)
	) {
		return true;
	}
	for (const [escape] of code.matchAll(/\\(?:u00|x)[\da-fA-F]{2}/g)) {
		if (/[a-z_]/i.test(String.fromCharCode(Number.parseInt(escape.slice(-2), 16)))) {
			return true;
		}
	}
	if (!rewriteDynamicImport) {
		return false;
	}
	// Quoted keys can contain identity escapes and line continuations.
	if (
		/\\[\r\n\u2028\u2029]/.test(code) ||
		/["'](?:eval|Function)["']/.test(code.replaceAll("\\", ""))
	) {
		return true;
	}
	// Allow only unambiguous bare Function.prototype reads, never obj.Function.
	return /\beval\b|Function/.test(
		code.replaceAll(/(?:return |[=(:,])Function\.prototype(?=[.[),;}])/g, ""),
	);
}

function rewriteLauncherSyntax(
	code: string,
	rewriteDynamicImport: boolean,
): { code: string; metaName: string; importName: string | undefined } | { reason: string } {
	if (!needsSyntaxTree(code, rewriteDynamicImport)) {
		return { code, metaName: "__crustImportMeta", importName: undefined };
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
	const possibleRebindings = new Set<string>();
	const objectLiterals = new Set<string>();
	const generatorReceivers = new Set<string>();
	const edits: Array<Extract<AnyNode, { type: "MetaProperty" | "ImportExpression" }>> = [];
	const pending: Array<AnyNode> = [program];
	for (let node = pending.pop(); node; node = pending.pop()) {
		if (
			rewriteDynamicImport &&
			node.type === "VariableDeclarator" &&
			node.id.type === "Identifier" &&
			node.init?.type === "ObjectExpression"
		) {
			names.add(node.id.name);
			objectLiterals.add(node.id.name);
			pending.push(node.init);
			continue;
		}
		if (rewriteDynamicImport && node.type === "ObjectExpression") {
			// A literal key doesn't read a binding. Destructuring keys can capture a constructor.
			for (const property of node.properties) {
				pending.push(
					property.type === "Property" && !property.computed ? property.value : property,
				);
			}
			continue;
		}
		if (rewriteDynamicImport && node.type === "MemberExpression") {
			const { object, property } = node;
			const key =
				!node.computed && property.type === "Identifier"
					? property.name
					: property.type === "Literal"
						? property.value
						: undefined;
			// Reading Function.prototype alone does not capture the constructor.
			if (key === "prototype" && object.type === "Identifier" && object.name === "Function") {
				continue;
			}
			const generator = key === "eval" || key === "Function";
			if (object.type === "Identifier") {
				// A member read reserves the name but cannot rebind its receiver.
				names.add(object.name);
				if (generator) {
					generatorReceivers.add(object.name);
				}
			} else if (generator && object.type !== "ObjectExpression") {
				names.add(key);
			} else {
				pending.push(object);
			}
			if (node.computed) {
				pending.push(property);
			}
			continue;
		}
		if (node.type === "Identifier") {
			names.add(node.name);
			if (rewriteDynamicImport) {
				possibleRebindings.add(node.name);
			}
			continue;
		} else if (node.type === "Literal") {
			continue;
		} else if (node.type === "MetaProperty" && node.meta.name === "import") {
			edits.push(node);
			continue;
		} else if (rewriteDynamicImport && node.type === "ImportExpression") {
			edits.push(node);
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
	// Without scope analysis, another occurrence could reassign or shadow the object.
	const mayCapture = [...generatorReceivers].some(
		(name) => !objectLiterals.has(name) || possibleRebindings.has(name),
	);
	if (rewriteDynamicImport && (mayCapture || names.has("eval") || names.has("Function"))) {
		return { reason: "it references eval or Function" };
	}
	const metaName = uniqueName(names, "__crustImportMeta");
	let importName: string | undefined;
	let rewritten = "";
	let offset = 0;
	for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
		rewritten += code.slice(offset, edit.start);
		if (edit.type === "ImportExpression") {
			// Replace only the keyword: the arguments can contain further imports.
			importName ??= uniqueName(names, "__crustImport");
			rewritten += importName;
			offset = edit.start + "import".length;
		} else {
			rewritten += metaName;
			offset = edit.end;
		}
	}
	return { code: rewritten + code.slice(offset), metaName, importName };
}

/**
 * `code`, a one-file bundle as Bun wrote it, with every `import.meta` in it (not a string or a
 * comment that mentions it) read from the launcher's, or why not. The function the bundle runs in
 * takes the launcher's `import.meta` as `name`, `__crustImportMeta` with the first number that
 * makes it an unused identifier, so no binding of the bundle hides it.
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
): { code: string; name: string } | { reason: string } {
	const rewritten = rewriteLauncherSyntax(code, false);
	if ("reason" in rewritten) {
		return rewritten;
	}
	return { code: rewritten.code, name: rewritten.metaName };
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
	const read = rewriteLauncherSyntax(bundled, true);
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
 * path it is given to `outfile`. `cacheKeys` maps each first argument that gets a cache of its
 * own to the name its cache is kept under, so that a command's aliases share one.
 */
export async function installCodeCacheLauncher(
	outfile: string,
	buildLauncher: (launcherEntry: string) => Promise<void>,
	cacheKeys: ReadonlyMap<string, string> = new Map(),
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
			cacheKeys,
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
 * The first arguments whose runs get a code cache of their own, each with the name its cache is
 * kept under: a top-level command by its name and aliases, and a boolean flag of the root (such
 * as `--help`) by every spelling Core's documentation of it lists, with the negations it accepts;
 * a hidden flag too, which is parsed like any other.
 * A spelling a flag declares wins over a negation of the same text, as it does when Core parses.
 * What follows a command or flag is not read, so the caches of a CLI are at most as many as these.
 */
export function codeCacheKeysOf(snapshot: CommandSnapshot): Map<string, string> {
	const keys = new Map<string, string>();
	for (const [name, command] of Object.entries(snapshot.subCommands)) {
		for (const spelling of [name, ...(command.meta.aliases ?? [])]) {
			keys.set(spelling, name);
		}
	}
	const flags = buildCommandDocumentation({
		...snapshot,
		flags: withoutHidden(snapshot.flags),
	}).flags.filter((flag) => flag.type === "boolean");
	for (const flag of flags.filter((entry) => entry.negatable)) {
		for (const long of [flag.name, ...flag.aliases]) {
			keys.set(`--no-${long}`, `--${flag.name}`);
		}
	}
	for (const flag of flags) {
		for (const spelling of flag.spellings) {
			keys.set(spelling, `--${flag.name}`);
		}
	}
	return keys;
}

/** `flags` with none hidden, an exclusive group's members included: Core documents only those. */
function withoutHidden(flags: CommandSnapshot["flags"]): CommandSnapshot["flags"] {
	return Object.fromEntries(
		Object.entries(flags).map(([name, flag]) => [
			name,
			{ ...flag, hidden: false, ...(flag.flags && { flags: withoutHidden(flag.flags) }) },
		]),
	);
}

/**
 * The bin of a Node package whose bundle runs as a `vm.Script` with a V8 code cache. Node
 * compiles a module anew on every run, and its own compile cache keeps only what compiles before
 * the module runs; this cache, written when a run exits, also keeps every function that run
 * compiled.
 *
 * - Where: `crust-code-cache` in the user's cache directory (`XDG_CACHE_HOME` when absolute, else
 *   `~/.cache`; `%LOCALAPPDATA%\crust-code-cache\Cache` on Windows), as `@crustjs/store`'s
 *   `cacheDir` resolves it. Created 0700, and used only if it is a directory (not a symlink)
 *   owned by this user and not writable by group or others. Windows has no owner or mode bits
 *   here; there it must be a directory. One file per installed bundle (`<command>-<hash of its
 *   path>`), replaced by the next build or Node version that runs it.
 * - Per command: a cache holds the functions the run that wrote it compiled, and V8 reads all
 *   of it at every start, so one cache for every command would cost each of them the others'
 *   code. A first argument in `cacheKeys` (a top-level command, a flag of the root) has a file
 *   of its own (`<command>-<hash of the path and the key>`); any other shares the bundle's.
 * - Staleness: the file starts with a header naming the build (a hash of the bundle), the Node
 *   version and architecture, and the bundle file's inode, size and change time; any difference
 *   discards it. V8 itself rejects a cache made with other V8 flags (`cachedDataRejected`).
 * - Integrity: V8 does not checksum a cache it reads, and a flipped byte can crash it, so the
 *   payload is stored twice and used only if both copies are identical.
 * - Writes: a run with no file, or another header, leaves a header-only file; the next run
 *   writes the cache when it exits, so a CLI run once (a container, CI) never pays for it. A
 *   rejected or damaged cache is rewritten on exit. Each write goes to a temporary name, 0600,
 *   and is renamed into place (the cache after an `fsync`), so a reader sees a whole file.
 * - Pruning: the first payload writer each UTC day sweeps the shared directory for caches and
 *   temporary files not modified for 30 days. Reading a cache does not touch it, so even a cache
 *   in use can be removed by another writer and then written again.
 * - Never: under Bun or with `NODE_DISABLE_COMPILE_CACHE` set (Node's own switch, any value).
 *   Any failure runs the bundle without a cache.
 */
function codeCacheLauncherSource(
	command: string,
	bundleName: string,
	buildKey: string,
	cacheKeys: ReadonlyMap<string, string>,
	hasDynamicImport: boolean,
): string {
	const invoke = hasDynamicImport
		? "await script.runInThisContext()(import.meta, (specifier, options) => (options === undefined ? import(specifier) : import(specifier, options)));"
		: "await script.runInThisContext()(import.meta);";
	return `const fs = process.getBuiltinModule("node:fs");
const path = process.getBuiltinModule("node:path");
const filename = path.join(import.meta.dirname, ${JSON.stringify(bundleName)});
const cacheKeys = new Map(${JSON.stringify([...cacheKeys])});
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
// Runtime-generated source has no build-time AST. Let Node resolve imports in it rather
// than failing with ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING.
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
	const full = (dir) => dir !== undefined && path.isAbsolute(dir) && (path.sep === "/" || path.parse(dir).root.length > 1);
	const windows = process.platform === "win32";
	const configured = process.env[windows ? "LOCALAPPDATA" : "XDG_CACHE_HOME"];
	const home = full(configured) ? undefined : process.getBuiltinModule("node:os").homedir();
	const base = home === undefined ? configured : full(home) ? path.join(home, ...(windows ? ["AppData", "Local"] : [".cache"])) : undefined;
	if (base === undefined) return;
	const dir = path.join(base, "crust-code-cache", ...(windows ? ["Cache"] : []));
	// Without throwing: a thrown fs error costs more than the call.
	let dirStat = fs.lstatSync(dir, { throwIfNoEntry: false });
	const created = dirStat === undefined;
	if (created) {
		fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
		dirStat = fs.lstatSync(dir);
	}
	if (!dirStat.isDirectory() || (!windows && (dirStat.uid !== process.getuid() || (dirStat.mode & 0o022) !== 0))) return;
	const first = process.argv[2] ?? "";
	// A Map: an object literal would take a \`__proto__\` alias as its prototype.
	const key = cacheKeys.get(first);
	const name = key === undefined ? filename : filename + "\\0" + key;
	let hash = 0x811c9dc5;
	for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
	const file = path.join(dir, ${JSON.stringify(`${command}-`)} + (hash >>> 0).toString(16));
	const header = \`crust-code-cache ${buildKey} \${process.version} \${process.arch} \${stat.ino} \${stat.size} \${stat.ctimeMs}\\n\`;
	let data;
	try {
		if (!created) data = fs.readFileSync(file);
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
	if (payload === undefined) return;
	try {
		const dir = path.dirname(file);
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
				if (stamp ? Number(stamp[1]) < today : entry !== file && fs.lstatSync(entry).mtimeMs < stale) fs.unlinkSync(entry);
			} catch {}
		}
	} catch {}
}
`;
}
