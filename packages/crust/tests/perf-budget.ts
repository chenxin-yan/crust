// Budgets for what a package costs a CLI built from it: the text of a minified bundle, the
// modules a built CLI loads for one command line, and what a module imports at startup. A test
// states a budget as a contract; `name` heads every failure message.
// Keep this helper free of workspace imports: Style and TUI build no other packages first.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, expect, onTestFinished } from "vite-plus/test";

export const hasBun: boolean = spawnSync("bun", ["--version"], { timeout: 30_000 }).status === 0;

function bun(args: ReadonlyArray<string>, env?: NodeJS.ProcessEnv): string {
	const result = spawnSync("bun", args, { encoding: "utf8", env, timeout: 60_000 });
	if (result.status !== 0) {
		throw new Error(`bun ${args[0]} failed:\n${result.stderr || result.error?.message}`);
	}
	return result.stdout;
}

function expectTexts(
	where: string,
	text: string,
	absent: ReadonlyArray<string> = [],
	present: ReadonlyArray<string> = [],
): void {
	expect(
		absent.filter((part) => text.includes(part)),
		`${where} contains text it must not`,
	).toEqual([]);
	expect(
		present.filter((part) => !text.includes(part)),
		`${where} lacks text it must contain`,
	).toEqual([]);
}

export type BundleBudget = {
	name: string;
	/** The program to bundle, as source text. */
	source: string;
	target: "node" | "bun";
	/** `--define` values: `{ __CRUST_BUILT__: "true" }` bundles as `crust build` does. */
	define?: Record<string, string>;
	/** Packages left out of the bundle. */
	external?: ReadonlyArray<string>;
	/** Text the bundle must not contain. */
	absent?: ReadonlyArray<string>;
	/** Text the bundle must contain. */
	present?: ReadonlyArray<string>;
};

export type Bundle = { path: string; text: string };

/**
 * Bundles a program minified with `bun build` and checks its text. Call it inside a test: the
 * returned bundle is deleted when the test ends.
 */
export function bundleBudget(budget: BundleBudget): Bundle {
	const dir = mkdtempSync(join(tmpdir(), "crust-bundle-budget-"));
	onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
	const entry = join(dir, "entry.ts");
	writeFileSync(entry, budget.source);
	const path = join(dir, "out.js");
	bun([
		"build",
		entry,
		`--target=${budget.target}`,
		"--minify",
		...Object.entries(budget.define ?? {}).map(([key, value]) => `--define=${key}=${value}`),
		...(budget.external ?? []).flatMap((name) => ["--external", name]),
		"--outfile",
		path,
	]);
	const text = readFileSync(path, "utf8");
	expectTexts(`bundle budget "${budget.name}"`, text, budget.absent, budget.present);
	return { path, text };
}

// Logs each package or Node built-in the process imports or gets with process.getBuiltinModule.
const STARTUP_HOOKS = `import { registerHooks } from "node:module";
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (!/^(\\.|\\/|file:)/.test(specifier)) process.stderr.write("loaded " + specifier + "\\n");
		return nextResolve(specifier, context);
	},
});
const getBuiltinModule = process.getBuiltinModule;
process.getBuiltinModule = (id) => {
	process.stderr.write("loaded " + id + "\\n");
	return getBuiltinModule(id);
};
`;

/** A built-in under its `node:` name, so `async_hooks` and `node:async_hooks` are one module. */
const moduleName = (name: string) =>
	isBuiltin(name) && !name.startsWith("node:") ? `node:${name}` : name;

export type StartupBudget = {
	name: string;
	/** The CLI's source; built beside it, so the externals resolve from the package's node_modules. */
	entry: string;
	/** Packages left out of the bundle, so the process reports loading them. */
	external?: ReadonlyArray<string>;
};

type StartupRun = {
	env?: Record<string, string | undefined>;
	/** Packages or `node:` built-ins the command must load. */
	loads?: ReadonlyArray<string>;
	/** Packages or `node:` built-ins the command must not load. */
	doesNotLoad?: ReadonlyArray<string>;
};

export type StartupCli = {
	expectRun: (
		args: ReadonlyArray<string>,
		expected?: StartupRun,
	) => { stdout: string; stderr: string };
};

/**
 * Builds the CLI for Node as `crust build` does, once for the calling `describe`. `expectRun` starts it
 * on Node in an empty home, checks it exits 0 and what it loads, and returns the result.
 */
export function startupBudget(budget: StartupBudget): StartupCli {
	let built = "";
	let home = "";
	beforeAll(() => {
		built = mkdtempSync(join(dirname(budget.entry), ".built-"));
		home = mkdtempSync(join(tmpdir(), "crust-startup-budget-"));
		writeFileSync(join(built, "hooks.mjs"), STARTUP_HOOKS);
		bun([
			"build",
			budget.entry,
			"--target=node",
			"--define",
			"__CRUST_BUILT__=true",
			...(budget.external ?? []).flatMap((name) => ["--external", name]),
			"--outfile",
			join(built, "cli.mjs"),
		]);
	});
	afterAll(() => {
		rmSync(built, { recursive: true, force: true });
		rmSync(home, { recursive: true, force: true });
	});
	return {
		expectRun(args, expected = {}) {
			const result = spawnSync(
				process.execPath,
				["--import", pathToFileURL(join(built, "hooks.mjs")).href, join(built, "cli.mjs"), ...args],
				{
					cwd: home,
					encoding: "utf8",
					env: {
						...process.env,
						HOME: home,
						USERPROFILE: home,
						XDG_CONFIG_HOME: home,
						XDG_STATE_HOME: home,
						APPDATA: home,
						LOCALAPPDATA: home,
						...expected.env,
					},
					timeout: 30_000,
				},
			);
			if (result.error) {
				throw result.error;
			}
			const where = `startup budget "${budget.name}" for \`${args.join(" ")}\``;
			expect(result.status, `${where} exited with ${result.status}:\n${result.stderr}`).toBe(0);
			const loaded = new Set(result.stderr.match(/(?<=^loaded )\S+$/gmu)?.map(moduleName));
			expect(
				(expected.doesNotLoad ?? []).filter((name) => loaded.has(moduleName(name))),
				`${where} loads modules it must not`,
			).toEqual([]);
			expect(
				(expected.loads ?? []).filter((name) => !loaded.has(moduleName(name))),
				`${where} does not load modules it must`,
			).toEqual([]);
			return result;
		},
	};
}

// Runs on Bun: every import of each module reachable from ENTRY, as Bun's transpiler sees it.
// TypeScript drops an import used only as a type, which Bun's bundler metafile still lists.
const SCAN_IMPORTS = `import { readFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
const ts = new Bun.Transpiler({ loader: "ts", trimUnusedImports: true });
const js = new Bun.Transpiler({ loader: "js" });
const modules = {};
const visit = (file) => {
	if (modules[file]) return;
	const transpiler = /\\.[cm]?tsx?$/.test(file) ? ts : js;
	modules[file] = transpiler.scanImports(readFileSync(file, "utf8").replace(/^#!.*/, "")).map(({ kind, path }) => ({
		kind,
		path: path.startsWith(".") ? Bun.resolveSync(path, dirname(file)) : path,
	}));
	for (const { path } of modules[file]) if (isAbsolute(path) && /\\.[cm]?[jt]sx?$/.test(path)) visit(path);
};
visit(process.env.ENTRY);
process.stdout.write(JSON.stringify(modules));
`;

export type ImportGraph = {
	/** Each module reachable from the entry, by absolute path, and what it imports. */
	modules: Map<string, ReadonlyArray<{ kind: string; path: string }>>;
	/** The modules (absolute paths) and packages `from` imports through static imports, or also through import(). */
	reach: (from: string, through: "startup" | "use") => Set<string>;
};

function isObject(value: unknown): value is object {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The import edges the scan printed for one module. */
function importEdges(value: unknown): ReadonlyArray<{ kind: string; path: string }> {
	if (!Array.isArray(value)) {
		throw new Error(`Expected a module's imports, not ${JSON.stringify(value)}`);
	}
	return value.map((edge: unknown) => {
		if (
			!isObject(edge) ||
			!("kind" in edge) ||
			typeof edge.kind !== "string" ||
			!("path" in edge) ||
			typeof edge.path !== "string"
		) {
			throw new Error(`Expected an import edge, not ${JSON.stringify(edge)}`);
		}
		return { kind: edge.kind, path: edge.path };
	});
}

/** The import graph of `entry`, following relative imports; packages and built-ins are leaves. */
export function importGraph(entry: string): ImportGraph {
	const scanned: unknown = JSON.parse(
		bun(["--eval", SCAN_IMPORTS], { ...process.env, ENTRY: entry }),
	);
	if (!isObject(scanned)) {
		throw new Error(`Expected the scanned modules, not ${JSON.stringify(scanned)}`);
	}
	const modules = new Map(
		Object.entries(scanned).map(([file, edges]) => [file, importEdges(edges)] as const),
	);
	return {
		modules,
		reach(from, through) {
			const reached = new Set([from]);
			for (const path of reached) {
				for (const edge of modules.get(path) ?? []) {
					if (through === "use" || edge.kind !== "dynamic-import") {
						reached.add(edge.path);
					}
				}
			}
			return reached;
		},
	};
}

export type ImportBudget = {
	name: string;
	entry: string;
	/** Prefixes of every package or built-in the entry may import at startup. */
	allow?: ReadonlyArray<string>;
	/** Modules (absolute paths) or prefixes of packages and built-ins the entry must not import at startup. */
	deny?: ReadonlyArray<string>;
	/** Modules the entry must reach through import() and not import at startup, so loaded only on use. */
	onUse?: ReadonlyArray<string>;
	/** Text no module the entry imports at startup may contain. */
	absent?: ReadonlyArray<string>;
};

/** Checks what `entry` imports at startup and returns its import graph. */
export function importBudget(budget: ImportBudget): ImportGraph & { startup: Set<string> } {
	const graph = importGraph(budget.entry);
	const startup = graph.reach(budget.entry, "startup");
	const where = `import budget "${budget.name}"`;
	const packages = [...startup].filter((path) => !isAbsolute(path));
	if (budget.allow) {
		const allow = budget.allow;
		expect(
			packages.filter((name) => !allow.some((prefix) => name.startsWith(prefix))),
			`${where} imports at startup packages outside ${JSON.stringify(allow)}`,
		).toEqual([]);
	}
	expect(
		[...startup].filter((path) => budget.deny?.some((prefix) => path.startsWith(prefix))),
		`${where} imports at startup modules it must not`,
	).toEqual([]);
	const onUse = graph.reach(budget.entry, "use");
	expect(
		(budget.onUse ?? []).filter((path) => !onUse.has(path) || startup.has(path)),
		`${where} does not reach only through import() modules it must`,
	).toEqual([]);
	for (const path of budget.absent ? startup : []) {
		if (isAbsolute(path)) {
			expectTexts(`${where}: ${path}`, readFileSync(path, "utf8"), budget.absent);
		}
	}
	return { ...graph, startup };
}
