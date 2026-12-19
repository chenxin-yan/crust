import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { which } from "@crustjs/utils/process";
import { satisfies } from "verkit";

import { BUN_TARGETS, hostTarget as resolveHostTarget } from "../src/targets.ts";

export function hostTarget() {
	return resolveHostTarget(BUN_TARGETS);
}

/** The Bun target of this machine, or an error on a host Bun does not build for. */
export function requireHostTarget() {
	return defined(hostTarget(), "a Bun target for this host");
}

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}

/** The path of `name` on PATH, or an error that names the missing tool. */
export function requireTool(name: string): string {
	return defined(which(name), `${name} on PATH`);
}

/** The last line a command printed, such as the tarball `npm pack` names. */
export function lastLine(stdout: string): string {
	const line = stdout.trim().split("\n").at(-1);
	if (!line) {
		throw new Error("Expected a line of output");
	}
	return line;
}

/** The object `text` is as JSON, such as what a fixture printed. */
export function parseJsonObject(text: string): JsonObject {
	const value = parseJsonText(text);
	if (!isJsonObject(value)) {
		throw new Error(`Expected a JSON object, not ${text}`);
	}
	return value;
}

/** The object a JSON file holds, such as a staged `package.json`. */
export function readJsonObject(path: string): JsonObject {
	return parseJsonObject(readFileSync(path, "utf8"));
}

/** The PIDs a fixture recorded as a JSON array. */
export function parsePids(text: string): ReadonlyArray<number> {
	const pids = parseJsonText(text);
	if (!isJsonArray(pids) || !pids.every((pid) => typeof pid === "number")) {
		throw new Error(`Expected a JSON array of PIDs, not ${text}`);
	}
	return pids;
}

/** The `version` of the package in `dir`. */
export function packageVersion(dir: string): string {
	const { version } = readJsonObject(join(dir, "package.json"));
	if (typeof version !== "string") {
		throw new Error(`${dir} has no package version`);
	}
	return version;
}

/** The object at `key` of a JSON object; an absent field is an empty one. */
function objectField(value: JsonObject, key: string): JsonObject {
	const field = value[key];
	return isJsonObject(field) ? field : {};
}

/** Narrow a JSON value to an array; `Array.isArray` narrows a readonly array to `any[]`. */
export function isJsonArray(value: JsonValue | undefined): value is ReadonlyArray<JsonValue> {
	return Array.isArray(value);
}

/**
 * Directory of a node able to build Node standalone binaries with the pinned
 * tsdown: the node on PATH. Null skips those tests; the repository's pinned
 * Node 26 qualifies. >=26 is the verified intersection of tsdown 0.23's engines
 * and executable minimum; the build itself reads both from the installed tsdown.
 */
export function seaNodeBinDir(): string | null {
	const node = which("node");
	if (!node) {
		return null;
	}
	const version = spawnSync(node, ["--version"], { encoding: "utf8", timeout: 10_000 }).stdout;
	return satisfies(version.trim(), ">=26.0.0") ? dirname(node) : null;
}

/** {@link seaNodeBinDir}, or an error where no node on PATH qualifies. */
export function requireSeaNodeBinDir(): string {
	return defined(seaNodeBinDir(), "a node on PATH that builds standalone binaries");
}

/**
 * Installs the Node binary backend in `project` the way pnpm does: a link to this
 * package's tsdown, whose real directory has @tsdown/exe beside it.
 */
export function linkNodeExeBackend(project: string): void {
	const modules = join(project, "node_modules");
	mkdirSync(modules, { recursive: true });
	symlinkSync(
		realpathSync(join(import.meta.dirname, "..", "node_modules", "tsdown")),
		join(modules, "tsdown"),
		"junction",
	);
}

const frameworkDir = join(import.meta.dirname, "..", "..", "crustjs");

export function linkFramework(project: string): void {
	const modules = join(project, "node_modules");
	mkdirSync(modules, { recursive: true });
	symlinkSync(frameworkDir, join(modules, "crustjs"), "junction");
}

/**
 * The executable of the oldest `runtime` that `crustjs`'s `engines` allows
 * (`">=24"` is Node 24.0.0), fetched through mise. Tests that call it carry the
 * `mise` tag, so they skip where mise is missing outside CI.
 */
export function floorRuntime(runtime: "node" | "bun"): string {
	const range = objectField(readJsonObject(join(frameworkDir, "package.json")), "engines")[runtime];
	if (typeof range !== "string" || !range.startsWith(">=")) {
		throw new Error(`crustjs engines.${runtime} is not a ">=" range`);
	}
	const version = [...range.slice(2).split("."), "0", "0"].slice(0, 3).join(".");
	return miseRuntime(runtime, version);
}

export function miseRuntime(runtime: "node" | "bun", version: string): string {
	const found = spawnSync(
		"mise",
		["exec", `${runtime}@${version}`, "--", runtime, "-e", "console.log(process.execPath)"],
		{ encoding: "utf8", timeout: 300_000 },
	);
	if (found.status !== 0) {
		throw new Error(`mise could not provide ${runtime} ${version}: ${found.stderr || found.error}`);
	}
	return found.stdout.trim();
}

/**
 * `names` and every workspace package npm installs with them: their `dependencies` and
 * required `peerDependencies`, transitively. A test that installs a local build takes all of
 * these from the workspace, because the versions a release PR bumps are not on npm yet.
 */
export function workspaceClosure(
	names: ReadonlyArray<string>,
): Array<{ name: string; dir: string }> {
	const packagesDir = join(import.meta.dirname, "..", "..");
	const workspace = new Map<string, { dir: string; needs: Array<string> }>();
	for (const manifest of globSync("*/package.json", { cwd: packagesDir })) {
		const dir = join(packagesDir, dirname(manifest));
		const pkg = readJsonObject(join(packagesDir, manifest));
		if (typeof pkg.name !== "string") {
			throw new Error(`${dir} names no package`);
		}
		const optional = objectField(pkg, "peerDependenciesMeta");
		const peers = Object.keys(objectField(pkg, "peerDependencies")).filter(
			(peer) => !objectField(optional, peer).optional,
		);
		workspace.set(pkg.name, {
			dir,
			needs: [...Object.keys(objectField(pkg, "dependencies")), ...peers],
		});
	}
	const closure = new Map<string, string>();
	const pending = [...names];
	for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
		const pkg = workspace.get(name);
		if (!pkg || closure.has(name)) {
			continue;
		}
		closure.set(name, pkg.dir);
		pending.push(...pkg.needs);
	}
	return [...closure].map(([name, dir]) => ({ name, dir }));
}

/** Runs `run` with `dir` first on PATH, where crust looks up compilers. */
export async function withPathPrefix<T>(dir: string, run: () => Promise<T>): Promise<T> {
	const path = process.env.PATH;
	process.env.PATH = `${dir}${delimiter}${path ?? ""}`;
	try {
		return await run();
	} finally {
		process.env.PATH = path;
	}
}
