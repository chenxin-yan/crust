import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

import type { CommandSnapshot } from "@crustjs/core/tooling";
import { parseJsonText } from "@crustjs/utils/json";
import { runProcess } from "@crustjs/utils/process";
import type { RunProcessResult } from "@crustjs/utils/process";

import type { BuildRunner } from "./compilers.ts";

const PASS_TIMEOUT_MS = 30_000;
/** The first argvs of {@link precomputedArgvs}, root `--help` and `--version`, judged before the rest. */
const PROBE_ARGVS = 2;

/**
 * Environment variables a precomputed output may read. Crust's colour detection reads
 * `FORCE_COLOR` first, and the shipped check falls through when it is set; with it unset on a
 * non-terminal (the state the passes run in) the detection reads no other variable, so a read of
 * `NO_COLOR`, `TERM` or `COLORTERM` is the app's and turns precomputation off. Node's module
 * loader reads `WATCH_REPORT_DEPENDENCIES`, which only `node --watch` sets, to send loaded file
 * names to its parent. Every other key read during a pass turns precomputation off.
 */
export const PRECOMPUTE_ENV_ALLOWLIST = ["FORCE_COLOR", "WATCH_REPORT_DEPENDENCIES"] as const;

/** Root `--help` and `--version`, and `--help` under every command path (canonical names only). */
export function precomputedArgvs(snapshot: CommandSnapshot): Array<Array<string>> {
	const argvs = [["--help"], ["--version"]];
	const visit = (command: CommandSnapshot, path: Array<string>): void => {
		for (const [name, child] of Object.entries(command.subCommands)) {
			argvs.push([...path, name, "--help"]);
			visit(child, [...path, name]);
		}
	};
	visit(snapshot, []);
	return argvs;
}

/** Sidecar beside a package's `bin/<command>.js`: the precomputed outputs as one JSON object. */
export function precomputedSidecarName(command: string): string {
	return `${command}.precomputed.json`;
}

/**
 * Source of the module the build imports first in the entry, or in a Node package's code cache
 * launcher, so it runs before any of the app (and, in the launcher, before the bundle is read).
 * It prints a precomputed output and exits only under the conditions the build rendered it in:
 * argv is exactly a rendered one, not Windows (Core writes through `process.stdout` there),
 * `FORCE_COLOR` unset, neither stdout nor stderr a terminal, stdin the null device (the passes
 * ran so; a pipe, a file or a terminal may carry input the app reads), and for a package bundle,
 * the bundle is the program (`process.argv[1]`, through any link).
 * Anything else, or a missing or unreadable `outputs` file, returns and the app runs.
 * `outputs` is read only when argv ends in `--help` or `--version`, so a run never parses the
 * text. The write is Core's own (`writeProcessOutput`): a closed reader exits 141 as Core does.
 *
 * @param terminalModule - Absolute path of the `@crustjs/utils/terminal` the app's Core imports.
 * @param outputs - `{ sidecar }`: a file beside the bundle; `{ embedded }`: a file the compiler
 *   embeds in the executable; `{ seaAsset }`: the key of a Node single-executable asset.
 */
export function precomputedCheckSource(
	terminalModule: string,
	outputs: { sidecar: string } | { embedded: string } | { seaAsset: string },
): string {
	const fs = 'process.getBuiltinModule("node:fs")';
	const text =
		"sidecar" in outputs
			? `${fs}.readFileSync(new URL(${JSON.stringify(`./${outputs.sidecar}`)}, import.meta.url), "utf8")`
			: "embedded" in outputs
				? `${fs}.readFileSync(embeddedOutputs, "utf8")`
				: `process.getBuiltinModule("node:sea").getAsset(${JSON.stringify(outputs.seaAsset)}, "utf8")`;
	return `import { isTerminal, writeProcessOutput } from ${JSON.stringify(terminalModule)};
${"embedded" in outputs ? `import embeddedOutputs from ${JSON.stringify(outputs.embedded)} with { type: "file" };\n` : ""}{
	const argv = process.argv.slice(2);
	const last = argv.at(-1);
	// A function, so a run compiles none of it: inline, the unused code cost Bun 0.6 M instructions per run.
	const print = () => {
		if (process.platform === "win32" || process.env.FORCE_COLOR !== undefined || isTerminal(1) || isTerminal(2)) return;
		try {
			const input = ${fs}.fstatSync(0);
			if (!input.isCharacterDevice() || input.rdev !== ${fs}.statSync("/dev/null").rdev) return;
		} catch {
			return;
		}
${
	"sidecar" in outputs
		? `		// Only as the program: a program importing the bundle keeps its own argv and its run.
		try {
			if (${fs}.realpathSync(process.argv[1]) !== ${fs}.realpathSync(new URL(import.meta.url))) return;
		} catch {
			return;
		}
`
		: ""
}		let text;
		try {
			const outputs = JSON.parse(${text});
			const key = argv.join("\\0");
			if (Object.hasOwn(outputs, key) && typeof outputs[key] === "string") text = outputs[key];
		} catch {}
		if (text === undefined) return;
		try {
			writeProcessOutput(1, text);
		} catch (error) {
			if (error?.cause === "SIGPIPE") process.exit(141);
			// shortcut: another write failure leaves the run to the app, which may repeat bytes already written; track the offset if one is ever seen.
			return;
		}
		process.exit(0);
	};
	if (last === "--help" || last === "--version") print();
}
`;
}

/**
 * Preloaded into every pass. Appends each environment key the process reads to
 * `CRUST_INTERNAL_PRECOMPUTE_RECORD` as it is first read, one JSON string per line (`*` when it
 * lists the environment), so a read in an exit listener the app adds after this one counts too;
 * its own exit listener appends `true`, which tells the build the pass reached its exit.
 * `process.env` becomes a recording Proxy; unset keys are also caught on the environment object's
 * prototype, which is the only way to see Bun's aliases (`Bun.env`, `import.meta.env`). With
 * `fake`, the process also reports another POSIX platform and architecture.
 */
function recorderSource(fake: { platform: string; arch: string } | undefined): string {
	return `const fs = process.getBuiltinModule("node:fs");
const recordPath = process.env.CRUST_INTERNAL_PRECOMPUTE_RECORD;
delete process.env.CRUST_INTERNAL_PRECOMPUTE_RECORD;
const seen = new Set();
const record = (key) => {
	if (typeof key === "string" && !seen.has(key)) {
		seen.add(key);
		fs.appendFileSync(recordPath, JSON.stringify(key) + "\\n");
	}
};
const env = process.env;
Object.setPrototypeOf(env, new Proxy(Object.getPrototypeOf(env) ?? Object.prototype, {
	get(target, key, receiver) { record(key); return Reflect.get(target, key, receiver); },
	has(target, key) { record(key); return Reflect.has(target, key); },
}));
process.env = new Proxy(env, {
	get(target, key) { record(key); return Reflect.get(target, key); },
	has(target, key) { record(key); return Reflect.has(target, key); },
	getOwnPropertyDescriptor(target, key) { record(key); return Reflect.getOwnPropertyDescriptor(target, key); },
	ownKeys(target) { record("*"); return Reflect.ownKeys(target); },
});
${
	fake === undefined
		? ""
		: `const os = process.getBuiltinModule("node:os");
Object.defineProperty(process, "platform", { value: ${JSON.stringify(fake.platform)}, configurable: true, enumerable: true });
Object.defineProperty(process, "arch", { value: ${JSON.stringify(fake.arch)}, configurable: true, enumerable: true });
os.platform = () => ${JSON.stringify(fake.platform)};
os.arch = () => ${JSON.stringify(fake.arch)};
os.machine = () => ${JSON.stringify(fake.arch === "arm64" ? "aarch64" : "x86_64")};
os.type = () => ${JSON.stringify(fake.platform === "darwin" ? "Darwin" : "Linux")};
`
}process.on("exit", () => fs.appendFileSync(recordPath, "true\\n"));
`;
}

type PassOutput = { stdout: string; stderr: string; exitCode: number | null };

async function mapLimit<T, R>(
	items: ReadonlyArray<T>,
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<Array<R>> {
	const results: Array<R> = [];
	// One iterator shared by the workers: each takes the next item when it is free.
	const queue = items.entries();
	const worker = async (): Promise<void> => {
		for (const [index, item] of queue) {
			results[index] = await fn(item, index);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

/**
 * How to start the built CLI: the runtime and its preload flag, or none for an executable, which
 * takes the preload flag from `BUN_OPTIONS` (Bun) or `NODE_OPTIONS` (Node); and the environment
 * it needs.
 */
export type PrecomputeRuntime = {
	command: string | undefined;
	/** `--require` for a Node single executable, which ignores `--import`. */
	preloadFlag: "--preload" | "--import" | "--require";
	/** Kept in the isolated pass too (a compiled Crust running as bun needs `BUN_BE_BUN`). */
	env: NodeJS.ProcessEnv;
};

export function bunPrecomputeRuntime(runner: BuildRunner): PrecomputeRuntime {
	return {
		command: runner.command,
		preloadFlag: "--preload",
		env: runner.env.BUN_BE_BUN === undefined ? {} : { BUN_BE_BUN: runner.env.BUN_BE_BUN },
	};
}

/**
 * The outputs a built CLI may print without loading its app, keyed by argv joined with NUL; or
 * the reason precomputation is off. `bundle` is the built CLI (no outputs file beside it yet,
 * so the check falls through), inside `packageDir`, the package it ships in.
 *
 * Each argv runs as its own process, with stdin the null device and stdout and stderr pipes,
 * twice: as the build runs (cwd, environment without `FORCE_COLOR`), and from a copy of the
 * package at another path with the CLI under another file name, in an empty directory, with only `HOME`,
 * `TMPDIR`, `TZ` and `LC_ALL` (each different) set, and another POSIX platform and
 * architecture reported. Off when a pass reads an environment key outside
 * {@link PRECOMPUTE_ENV_ALLOWLIST} or lists the environment, when the two passes differ in any
 * argv's stdout, stderr or exit status, or when no argv exits 0 with only stdout. `scratchDir`
 * must lie inside the project, so the copy resolves the same `node_modules`. A compiled Bun
 * executable runs itself, with the recorder in `BUN_OPTIONS`. The other file name is
 * `isolatedBundle`'s, a CLI built like `bundle` under that name for a compiler that builds the
 * name in (Bun); by default a copy of `bundle` named `isolated-<name>`.
 * Root `--help` and `--version` are judged first; the other argvs run only when they pass.
 */
export async function precomputeOutputs(
	bundle: string,
	packageDir: string,
	argvs: ReadonlyArray<ReadonlyArray<string>>,
	cwd: string,
	runtime: PrecomputeRuntime,
	buildEnv: NodeJS.ProcessEnv,
	scratchDir: string,
	isolatedBundle?: string,
): Promise<Map<string, string> | string> {
	const fake = {
		platform: process.platform === "darwin" ? "linux" : "darwin",
		arch: process.arch === "arm64" ? "x64" : "arm64",
	};
	const dir = mkdtempSync(join(scratchDir, "precompute-"));
	// Outside the project: `BUN_OPTIONS` splits on whitespace and has no quoting.
	const recorderDir = mkdtempSync(join(tmpdir(), "crust-precompute-"));
	try {
		if (/\s/.test(recorderDir)) {
			return `the temporary directory ${recorderDir} contains whitespace`;
		}
		const copy = join(dir, "package");
		cpSync(packageDir, copy, {
			recursive: true,
			verbatimSymlinks: true,
			filter: (source) => resolve(source) !== resolve(bundle),
		});
		// Output that names the running file (`process.argv[1]`, `process.execPath`) then differs.
		const renamedBundle = join(
			copy,
			dirname(relative(packageDir, bundle)),
			basename(isolatedBundle ?? `isolated-${basename(bundle)}`),
		);
		cpSync(isolatedBundle ?? bundle, renamedBundle);
		const emptyCwd = join(dir, "cwd");
		const home = join(dir, "home");
		const temp = join(dir, "tmp");
		for (const path of [emptyCwd, home, temp]) {
			mkdirSync(path);
		}
		const buildRecorder = join(recorderDir, "record-build.mjs");
		const isolatedRecorder = join(recorderDir, "record-isolated.mjs");
		writeFileSync(buildRecorder, recorderSource(undefined));
		writeFileSync(isolatedRecorder, recorderSource(fake));
		const { FORCE_COLOR: _forceColor, ...builtEnv } = buildEnv;
		if (runtime.command === undefined) {
			// A packaged Crust compiles as bun with it set; the built executable would run as bun too.
			delete builtEnv.BUN_BE_BUN;
		}
		const passes = [
			{ bundle, cwd, env: { ...builtEnv, ...runtime.env }, recorder: buildRecorder },
			{
				bundle: renamedBundle,
				cwd: emptyCwd,
				env: {
					...runtime.env,
					HOME: home,
					TMPDIR: temp,
					TZ: process.env.TZ === "Pacific/Chatham" ? "Asia/Kathmandu" : "Pacific/Chatham",
					LC_ALL: "C",
				},
				recorder: isolatedRecorder,
			},
		];
		const read = new Set<string>();
		const runArgv = async (
			argv: ReadonlyArray<string>,
			pass: (typeof passes)[number],
			recordPath: string,
		): Promise<PassOutput | { failure: string }> => {
			const env: NodeJS.ProcessEnv = {
				...pass.env,
				CRUST_INTERNAL_PRECOMPUTE_RECORD: recordPath,
			};
			const [command, args] =
				runtime.command === undefined
					? [pass.bundle, argv]
					: [runtime.command, [runtime.preloadFlag, pass.recorder, pass.bundle, ...argv]];
			if (runtime.command === undefined) {
				env[runtime.preloadFlag === "--preload" ? "BUN_OPTIONS" : "NODE_OPTIONS"] =
					`${runtime.preloadFlag} ${pass.recorder}`;
			}
			let result: RunProcessResult;
			try {
				// Collected, so stdin is the null device: the one stdin the shipped check accepts.
				result = await runProcess(command, args, {
					env,
					cwd: pass.cwd,
					timeout: PASS_TIMEOUT_MS,
				});
			} catch (error) {
				return { failure: error instanceof Error ? error.message : String(error) };
			}
			let exited = false;
			const record = existsSync(recordPath) ? readFileSync(recordPath, "utf8") : "";
			for (const line of record.split("\n")) {
				const entry = line === "" ? undefined : parseJsonText(line);
				if (typeof entry === "string") {
					read.add(entry);
				} else if (entry === true) {
					exited = true;
				}
			}
			return exited
				? result
				: {
						failure: `it ended (${result.signal ?? `exit status ${result.exitCode}`}) before its exit event${result.stderr === "" ? "" : `: ${result.stderr.trim().split("\n").at(-1)}`}`,
					};
		};
		const outputs = new Map<string, string>();
		/** Runs `batch` in both passes; the reason precomputation is off, or undefined. */
		const judge = async (
			batch: ReadonlyArray<ReadonlyArray<string>>,
			first: number,
		): Promise<string | undefined> => {
			const runs = await mapLimit(
				batch.flatMap((argv) => passes.map((pass) => ({ argv, pass }))),
				availableParallelism(),
				({ argv, pass }, index) => runArgv(argv, pass, join(dir, `record-${first + index}.json`)),
			);
			if (read.has("*")) {
				return "it lists the environment";
			}
			const unlisted = [...read].filter(
				(key) => !PRECOMPUTE_ENV_ALLOWLIST.some((allowed) => allowed === key),
			);
			if (unlisted.length > 0) {
				return `it reads ${unlisted.toSorted().join(", ")} from the environment`;
			}
			for (const [index, argv] of batch.entries()) {
				const [built, isolated] = runs.slice(2 * index, 2 * index + 2);
				if (
					built === undefined ||
					isolated === undefined ||
					"failure" in built ||
					"failure" in isolated
				) {
					const [failure] = [built, isolated].flatMap((run) =>
						run !== undefined && "failure" in run ? [run.failure] : [],
					);
					return `\`${argv.join(" ")}\` did not finish${failure === undefined ? "" : `: ${failure}`}`;
				}
				if (
					built.stdout !== isolated.stdout ||
					built.stderr !== isolated.stderr ||
					built.exitCode !== isolated.exitCode
				) {
					return `\`${argv.join(" ")}\` prints differently in another directory, environment or platform`;
				}
				// U+FFFD: stdout was not valid UTF-8, which a JSON string cannot carry byte for byte.
				if (
					built.exitCode === 0 &&
					built.stderr === "" &&
					built.stdout !== "" &&
					!built.stdout.includes("\uFFFD")
				) {
					outputs.set(argv.join("\0"), built.stdout);
				}
			}
			return undefined;
		};
		// Root `--help` and `--version` first: an app that cannot be precomputed is started four
		// times, not twice per argv, so whatever its help does happens on the build machine less.
		const probe = argvs.slice(0, PROBE_ARGVS);
		const reason =
			(await judge(probe, 0)) ?? (await judge(argvs.slice(PROBE_ARGVS), 2 * PROBE_ARGVS));
		if (reason !== undefined) {
			return reason;
		}
		if (outputs.size === 0) {
			return "no --help or --version exits 0 with only standard output";
		}
		return outputs;
	} finally {
		rmSync(dir, { recursive: true, force: true });
		rmSync(recorderDir, { recursive: true, force: true });
	}
}

/** `outputs` as the JSON the check reads. */
export function precomputedOutputsJson(outputs: Map<string, string>): string {
	return JSON.stringify(Object.fromEntries(outputs));
}

/**
 * Absolute path of the `@crustjs/utils/terminal` module the entry's own `@crustjs/core` imports,
 * as Bun resolves it, so the check shares the bundle's copy; undefined when it cannot be found.
 */
export async function resolveTerminalModule(
	entryPath: string,
	runner: BuildRunner,
): Promise<string | undefined> {
	const result = await runProcess(
		runner.command,
		[
			// Without it Bun falls back to its global install cache: another Core than the entry's.
			"--no-install",
			"-e",
			'const { dirname } = require("node:path"); process.stdout.write(Bun.resolveSync("@crustjs/utils/terminal", dirname(Bun.resolveSync("@crustjs/core", process.env.CRUST_INTERNAL_ENTRY_DIR))));',
		],
		{
			env: { ...runner.env, CRUST_INTERNAL_ENTRY_DIR: dirname(entryPath) },
			timeout: PASS_TIMEOUT_MS,
		},
	).catch(() => undefined);
	return result?.exitCode === 0 && result.stdout !== "" ? result.stdout : undefined;
}
