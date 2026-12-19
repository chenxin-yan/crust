import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { runProcess, which } from "@crustjs/utils/process";
import type { RunProcessResult } from "@crustjs/utils/process";
import { isValidRange, normalize as validVersion, satisfies } from "verkit";

import type { BuildRuntime } from "./targets.ts";

export type BuildRunner = {
	command: string;
	env: NodeJS.ProcessEnv;
};

/** A finished compiler process's stderr, then stdout, for error messages. */
export function processOutput({ stdout, stderr }: RunProcessResult): string {
	return [stderr.trim(), stdout.trim()].filter(Boolean).join("\n");
}

/** Every build uses the project's Bun on PATH, even for Node output. */
export function resolveBunBuildRunner(): BuildRunner {
	const bunPath = which("bun");
	if (!bunPath) {
		throw new Error(
			"bun was not found on PATH.\n  crust build requires Bun for bundling and Command Snapshots, including Node.js builds. Install Bun (https://bun.sh) and put it on PATH.",
		);
	}
	return { command: bunPath, env: { ...process.env } };
}

/** The external `node` on PATH runs tsdown's executable builder. */
export function resolveNodeBuildRunner(): BuildRunner {
	const nodePath = which("node");
	if (!nodePath) {
		throw new Error(
			"Node is required for node standalone binaries but was not found on PATH.\n  Binaries embed the selected node's version; install Node (https://nodejs.org) or put it first on PATH with your version manager.",
		);
	}
	return { command: nodePath, env: { ...process.env } };
}

const RUNTIME_LABELS = { bun: "Bun", node: "Node" } as const;

/** The compiler selected once for a build and the runtime version it embeds. */
export type BuildCompiler = {
	runtime: BuildRuntime;
	runner: BuildRunner;
	version: string;
};

const COMPILER_VERSION_TIMEOUT_MS = 30_000;

/**
 * Runtime version reported by the runner itself (`<command> --version`), never
 * the runtime hosting this process: `bun` prints `1.4.2`, `node` prints
 * `v24.21.0`. Use the compilation directory as `cwd` so version-manager
 * shims select the same runtime for the probe and the build. A
 * probe still running after {@link COMPILER_VERSION_TIMEOUT_MS} is killed and
 * fails the build, before `.crust/` is replaced.
 */
export async function readCompilerVersion(
	runtime: BuildRuntime,
	runner: BuildRunner,
	cwd: string,
): Promise<string> {
	const result = await runProcess(runner.command, ["--version"], {
		env: runner.env,
		cwd,
		stdio: "collect",
		timeoutMs: COMPILER_VERSION_TIMEOUT_MS,
	});
	const stdout = result.stdout.trim();
	const version = result.exitCode === 0 ? validVersion(stdout) : null;
	if (version === null) {
		const output = processOutput(result);
		throw new Error(
			`Could not read the ${RUNTIME_LABELS[runtime]} version from ${runner.command} --version (exit ${result.exitCode})${output ? `:\n${output}` : "."}`,
		);
	}
	return version;
}

/**
 * The value of `expression`, as a string, evaluated by `runner` with `-e` after `flags`; `value`
 * is undefined unless the process exits 0 having written it. The value goes to a file of its own,
 * not to stdout, where a project's `bunfig.toml` preload may print.
 */
export async function evaluateWithRunner(
	runner: BuildRunner,
	expression: string,
	options: {
		cwd?: string | undefined;
		env?: NodeJS.ProcessEnv;
		flags?: ReadonlyArray<string>;
	} = {},
): Promise<RunProcessResult & { value: string | undefined }> {
	const { mkdtemp, readFile, rm } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	const dir = await mkdtemp(
		pathModule.join(process.getBuiltinModule("node:os").tmpdir(), "crust-evaluate-"),
	);
	const file = pathModule.join(dir, "value");
	try {
		const result = await runProcess(
			runner.command,
			[
				...(options.flags ?? []),
				"-e",
				`require("node:fs").writeFileSync(process.env.CRUST_INTERNAL_VALUE_FILE, String(${expression}))`,
			],
			{
				env: { ...(options.env ?? runner.env), CRUST_INTERNAL_VALUE_FILE: file },
				cwd: options.cwd,
				stdio: "collect",
				timeoutMs: COMPILER_VERSION_TIMEOUT_MS,
			},
		);
		const value =
			result.exitCode === 0 ? await readFile(file, "utf8").catch(() => undefined) : undefined;
		return { ...result, value };
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/**
 * Those of `specifiers` that the building Bun, run in `cwd` as for {@link readCompilerVersion},
 * loads as built-in modules. Bun lists fewer than it loads (no `node:test`), and two of its
 * answers differ for some names (`isBuiltin("node:ws")` though no `node:ws` loads;
 * `Bun.resolveSync` accepts `bun:wrap`, `process.getBuiltinModule` does not): a name counts only
 * when `process.getBuiltinModule` returns it and `Bun.resolveSync` names no file.
 */
export async function readBunBuiltins(
	runner: BuildRunner,
	cwd: string,
	specifiers: ReadonlyArray<string>,
): Promise<ReadonlySet<string>> {
	const result = await evaluateWithRunner(
		runner,
		`JSON.stringify(JSON.parse(process.env.CRUST_INTERNAL_SPECIFIERS).filter((name) => { try { return process.getBuiltinModule(name) !== undefined && !require("node:path").isAbsolute(Bun.resolveSync(name, process.cwd())); } catch { return false; } }))`,
		{ cwd, env: { ...runner.env, CRUST_INTERNAL_SPECIFIERS: JSON.stringify(specifiers) } },
	);
	let names: JsonValue = null;
	try {
		names = parseJsonText(result.value ?? "");
	} catch {
		// Reported below with the output.
	}
	if (!isStringArray(names)) {
		const output = processOutput(result);
		throw new Error(
			`Could not read the built-in modules of ${runner.command} (exit ${result.exitCode})${output ? `:\n${output}` : "."}`,
		);
	}
	return new Set(names);
}

export function isVersionRange(value: JsonValue): value is string {
	return typeof value === "string" && isValidRange(value);
}

/**
 * Check the selected compiler against the project's `engines.<runtime>` with
 * npm semver semantics. An absent constraint allows any version; an exact
 * value is a requirement, not a request to install that version.
 */
export function assertCompilerSatisfiesEngines(
	compiler: BuildCompiler,
	userPackageJson: JsonObject,
): void {
	const { engines } = userPackageJson;
	if (engines === undefined) {
		return;
	}
	if (!isJsonObject(engines)) {
		throw new Error("package.json engines must be an object of runtime version ranges.");
	}
	const constraint = engines[compiler.runtime];
	if (constraint === undefined) {
		return;
	}
	const field = `package.json engines.${compiler.runtime}`;
	if (!isVersionRange(constraint)) {
		throw new Error(
			`${field} is not a valid semver range: ${JSON.stringify(constraint)}.\n  Use an exact version or range such as "1.4.2" or ">=1.4.0".`,
		);
	}
	if (!satisfies(compiler.version, constraint)) {
		const label = RUNTIME_LABELS[compiler.runtime];
		throw new Error(
			`${label} ${compiler.version} (${compiler.runner.command}) does not satisfy ${field} "${constraint}".\n` +
				`  Binaries embed the selected compiler's ${label} version; crust does not install or upgrade it.\n` +
				`  Put a matching ${compiler.runtime} first on PATH (e.g. with your version manager), or update ${field}.`,
		);
	}
}

/** Check the Bun selected for this build against the project's engines. */
export async function resolveBinaryCompiler(
	userPackageJson: JsonObject,
	cwd: string,
	runner: BuildRunner,
): Promise<BuildCompiler> {
	const compiler: BuildCompiler = {
		runtime: "bun",
		runner,
		version: await readCompilerVersion("bun", runner, cwd),
	};
	assertCompilerSatisfiesEngines(compiler, userPackageJson);
	return compiler;
}
