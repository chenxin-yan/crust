import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import type { BuildReport } from "@crustjs/core";
import { INSTALLED_COMMAND_NAME_RULE, isInstalledCommandName } from "@crustjs/core/tooling";
import { bold, dim, green, yellow } from "@crustjs/style";
import { isErrnoException } from "@crustjs/utils/error";
import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { isWithin } from "@crustjs/utils/path";
import { runProcess, which } from "@crustjs/utils/process";

import { ARTIFACT_KINDS } from "./artifact-kinds.ts";
import type { ArtifactKind } from "./artifact-kinds.ts";
import { mergeEntryArtifacts } from "./artifacts.ts";
import type { ArtifactOwner } from "./artifacts.ts";
import { installBytecodeLauncher } from "./bun-bytecode.ts";
import { discoverLazyCommands, execBuild, execScriptBuild } from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import { installCodeCacheLauncher } from "./code-cache.ts";
import {
	assertTargetsBuildableWithoutBun,
	processOutput,
	resolveBinaryCompiler,
	resolveBunBuildRunner,
} from "./compilers.ts";
import type { BuildCompiler, BuildRunner } from "./compilers.ts";
import {
	CRUST_DIR,
	assertPublishableRange,
	validatePackageIdentity,
	runDistributeBuild,
} from "./distribute.ts";
import type {
	BinEntry,
	BuildArtifact,
	DistributeBuildPlan,
	Distribution,
	LineIO,
} from "./distribute.ts";
import {
	execNodeBinaryBuild,
	formatCodeCache,
	provisionNodeExeTargets,
	resolveNodeBinaryCompiler,
} from "./node-exe.ts";
import {
	bunPrecomputeRuntime,
	precomputedArgvs,
	precomputedCheckSource,
	precomputedOutputsJson,
	precomputedSidecarName,
	precomputeOutputs,
	resolveTerminalModule,
} from "./precompute.ts";
import type { PrecomputeRuntime } from "./precompute.ts";
import { buildEntrypoint } from "./snapshot.ts";
import {
	BUILD_RUNTIMES,
	BUN_TARGETS,
	NODE_TARGETS,
	hostTarget,
	resolveTargets,
} from "./targets.ts";
import type { BuildRuntime, BunTarget, NodeTarget } from "./targets.ts";

function readUserPackageJson(cwd: string): JsonObject {
	const packageJsonPath = join(cwd, "package.json");
	if (!existsSync(packageJsonPath)) {
		throw new Error(
			`package.json not found in ${cwd}\n  crust build requires a package.json with name and version fields.`,
		);
	}

	let packageJson: JsonValue;
	try {
		packageJson = parseJsonText(readFileSync(packageJsonPath, "utf8"));
	} catch (error) {
		throw new Error(
			`Failed to parse package.json in ${cwd}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
	if (!isJsonObject(packageJson)) {
		throw new Error(`package.json in ${cwd} must contain a JSON object.`);
	}
	return packageJson;
}

// ────────────────────────────────────────────────────────────────────────────
// package.json "crust" configuration
// ────────────────────────────────────────────────────────────────────────────

/** Also mirrored by `schema/package.json`; build.test.ts guards against drift. */
export const CRUST_CONFIG_KEYS = [
	"runtime",
	"artifact",
	"targets",
	"bunPlugins",
	"include",
	"external",
	"lazy",
	"precompute",
	"codeCache",
] as const;

/** The `crust` block of the user's package.json, shape-validated. */
type CrustConfig = {
	runtime?: BuildRuntime;
	artifact?: ArtifactKind;
	targets?: Array<string>;
	bunPlugins?: Array<string>;
	include?: Array<string>;
	external?: Array<string>;
	lazy?: boolean;
	precompute?: boolean;
	codeCache?: boolean;
};

function isBuildRuntime(value: JsonValue): value is BuildRuntime {
	return typeof value === "string" && BUILD_RUNTIMES.some((runtime) => runtime === value);
}

function isArtifactKind(value: JsonValue): value is ArtifactKind {
	return typeof value === "string" && ARTIFACT_KINDS.some((kind) => kind === value);
}

function isString(value: JsonValue): value is string {
	return typeof value === "string";
}

export function readCrustConfig(pkg: JsonObject): CrustConfig {
	if (pkg.crust === undefined) {
		return {};
	}
	const crust = pkg.crust;
	const allowed = `Allowed keys: ${CRUST_CONFIG_KEYS.join(", ")}`;
	if (!isJsonObject(crust)) {
		throw new Error(`package.json crust must be an object. ${allowed}`);
	}
	const unknown = Object.keys(crust).find(
		(key) => !CRUST_CONFIG_KEYS.some((allowedKey) => allowedKey === key),
	);
	if (unknown !== undefined) {
		throw new Error(`Unknown package.json crust key ${JSON.stringify(unknown)}. ${allowed}`);
	}

	const config: CrustConfig = {};
	if (crust.runtime !== undefined) {
		if (!isBuildRuntime(crust.runtime)) {
			throw new Error(
				`Invalid package.json crust.runtime ${JSON.stringify(crust.runtime)}. Valid runtimes: ${BUILD_RUNTIMES.join(", ")}`,
			);
		}
		config.runtime = crust.runtime;
	}
	if (crust.artifact !== undefined) {
		if (!isArtifactKind(crust.artifact)) {
			throw new Error(
				`Invalid package.json crust.artifact ${JSON.stringify(crust.artifact)}. Valid artifacts: ${ARTIFACT_KINDS.join(", ")}`,
			);
		}
		config.artifact = crust.artifact;
	}
	if (crust.targets !== undefined) {
		// An empty list would mean "this machine's target" downstream, which it does not say.
		if (!isStringArray(crust.targets) || crust.targets.length === 0) {
			throw new Error(
				'package.json crust.targets must be a non-empty array of canonical compiler targets, e.g. ["bun-linux-x64", "bun-darwin-arm64"].',
			);
		}
		config.targets = crust.targets;
	}
	if (crust.bunPlugins !== undefined) {
		if (!isStringArray(crust.bunPlugins)) {
			throw new Error(
				'package.json crust.bunPlugins must be an array of Bun plugin module specifiers, e.g. ["@opentui/solid/bun-plugin", "./build/plugin.ts"].',
			);
		}
		config.bunPlugins = crust.bunPlugins;
	}
	if (crust.include !== undefined) {
		if (!isStringArray(crust.include)) {
			throw new Error(
				'package.json crust.include must be an array of directory names relative to the project root, e.g. ["templates"].',
			);
		}
		config.include = crust.include;
	}
	const external = crust.external;
	if (external !== undefined) {
		if (!isStringArray(external)) {
			throw new Error(
				'package.json crust.external must be an array of package names from dependencies, e.g. ["better-sqlite3"].',
			);
		}
		const duplicate = external.find((name, index) => external.indexOf(name) !== index);
		if (duplicate !== undefined) {
			throw new Error(
				`package.json crust.external lists ${JSON.stringify(duplicate)} more than once.`,
			);
		}
		config.external = external;
	}
	if (crust.lazy !== undefined) {
		if (typeof crust.lazy !== "boolean") {
			throw new Error(
				`package.json crust.lazy must be true or false, got ${JSON.stringify(crust.lazy)}.`,
			);
		}
		config.lazy = crust.lazy;
	}
	if (crust.precompute !== undefined) {
		if (typeof crust.precompute !== "boolean") {
			throw new Error(
				`package.json crust.precompute must be true or false, got ${JSON.stringify(crust.precompute)}.`,
			);
		}
		config.precompute = crust.precompute;
	}
	if (crust.codeCache !== undefined) {
		if (typeof crust.codeCache !== "boolean") {
			throw new Error(
				`package.json crust.codeCache must be true or false, got ${JSON.stringify(crust.codeCache)}.`,
			);
		}
		config.codeCache = crust.codeCache;
	}
	return config;
}

function hasDependency(pkg: JsonObject, name: string): boolean {
	return [pkg.dependencies, pkg.devDependencies].some((deps) => isJsonObject(deps) && name in deps);
}

const NON_DEPENDENCY_SECTIONS = [
	"devDependencies",
	"optionalDependencies",
	"peerDependencies",
] as const;

const rejectCrustPackage = (quoted: string, detail: string): never => {
	throw new Error(
		`package.json crust.external cannot name ${quoted}${detail}.\n  Crust packages must stay bundled: core detects a packaged build through a define the bundler injects, and an external Crust package would load a second copy of core.`,
	);
};

/**
 * `crust.external` names ship as root `dependencies` of a Node or Bun runtime
 * package, so each needs a publishable `dependencies` range. Crust packages
 * stay bundled: core reads `process.env.CRUST_INTERNAL_BUILD`, which the
 * bundler defines only in bundled code, and an external `@crustjs/*` package
 * would load a second copy of core.
 */
function validateExternal(
	external: ReadonlyArray<string>,
	pkg: JsonObject,
	configuredArtifact: ArtifactKind | undefined,
): void {
	if (external.length === 0) {
		return;
	}
	if (configuredArtifact === "binary") {
		throw new Error(
			"package.json crust.external is not supported for standalone binaries (artifact binary).\n  A binary bundles every dependency; remove crust.external or use artifact package.",
		);
	}
	const dependencies = isJsonObject(pkg.dependencies) ? pkg.dependencies : {};
	for (const name of external) {
		const quoted = JSON.stringify(name);
		if (name.startsWith("@crustjs/")) {
			rejectCrustPackage(quoted, "");
		}
		if (!Object.hasOwn(dependencies, name)) {
			const sections = NON_DEPENDENCY_SECTIONS.filter((section) => {
				const deps = pkg[section];
				return isJsonObject(deps) && Object.hasOwn(deps, name);
			});
			throw new Error(
				sections.length > 0
					? `package.json crust.external entry ${quoted} is in ${sections.join(" and ")}, not dependencies.\n  Only dependencies ship with the staged package; move ${quoted} to dependencies.`
					: `package.json crust.external entry ${quoted} is not in package.json dependencies.\n  crust.external names packages from dependencies, which ship with the staged package; add ${quoted} to dependencies.`,
			);
		}
		const range = dependencies[name];
		assertPublishableRange(range, `package.json dependencies[${quoted}]`);
		const aliased = /^npm:(@crustjs\/[^@]+)/.exec(range)?.[1];
		if (aliased !== undefined) {
			rejectCrustPackage(quoted, ` (an alias of ${aliased})`);
		}
	}
}

/** Where the build runtime came from, printed as `Runtime: <runtime> (<source>)`. */
type RuntimeSource = "from package.json" | "inferred from @types/node" | "default";

type ResolvedRuntime = { runtime: BuildRuntime; source: RuntimeSource };

/**
 * package.json `crust.runtime` > inference > Bun. Inference uses only
 * unambiguous signals: `@types/node` without `@types/bun`. Lockfiles say which
 * package manager installed dependencies, not which runtime runs the CLI, so
 * they are not consulted.
 */
function resolveBuildRuntime(pkg: JsonObject, config: CrustConfig): ResolvedRuntime {
	if (config.runtime !== undefined) {
		return { runtime: config.runtime, source: "from package.json" };
	}
	if (hasDependency(pkg, "@types/node") && !hasDependency(pkg, "@types/bun")) {
		return { runtime: "node", source: "inferred from @types/node" };
	}
	return { runtime: "bun", source: "default" };
}

const fileCount = (files: ReadonlyArray<string>) =>
	`${files.length} ${files.length === 1 ? "file" : "files"}`;

function printBuildReport(command: string, report: BuildReport, stdout: LineIO["stdout"]): void {
	if (report.extensions.length === 0) {
		return;
	}
	stdout(`Preparing Command Snapshot for ${command}...`);
	const idWidth = Math.max(...report.extensions.map(({ id }) => id.length));
	const countWidth = Math.max(...report.extensions.map(({ files }) => fileCount(files).length));
	for (const { id, files } of report.extensions) {
		const listed = files.slice(0, 3);
		const paths = [...listed, ...(files.length > 3 ? [`+${files.length - 3} more`] : [])].join(
			", ",
		);
		stdout(
			`  ${id.padEnd(idWidth)}  ${fileCount(files).padEnd(countWidth)}${paths ? `  ${paths}` : ""}`,
		);
	}
}

function resolveEnvFilePaths(
	cwd: string,
	envFiles: ReadonlyArray<string> | undefined,
): Array<string> {
	if (!envFiles || envFiles.length === 0) {
		return [];
	}

	return envFiles.map((envFile) => {
		const envPath = resolve(cwd, envFile);
		if (!existsSync(envPath)) {
			throw new Error(
				`Env file not found: ${envPath}\n  Specify a valid env file with --env-file <path>`,
			);
		}
		return envPath;
	});
}

// ────────────────────────────────────────────────────────────────────────────
// package.json "bin": command names and their source entries
// ────────────────────────────────────────────────────────────────────────────

/** Entry built when package.json has no `bin`. */
const DEFAULT_ENTRY = "src/cli.ts";

const BIN_EXAMPLE = `{ "my-cli": ${JSON.stringify(DEFAULT_ENTRY)} }`;

/**
 * A `bin` value as an absolute path. The path must be relative and lexically
 * inside the project (a symlink may point elsewhere, as for `crust.include`),
 * and must name an existing file, not a directory.
 */
function resolveEntryPath(cwd: string, command: string, source: string): string {
	const entryPath = resolve(cwd, source);
	if (isAbsolute(source) || entryPath === cwd || !isWithin(cwd, entryPath)) {
		throw new Error(
			`package.json bin ${JSON.stringify(command)} entry ${JSON.stringify(source)} must be a file inside the project root ${cwd}.`,
		);
	}
	if (!existsSync(entryPath)) {
		throw new Error(
			`Entry file not found: ${entryPath}\n  Point package.json bin ${JSON.stringify(command)} at your CLI source entry (default ${DEFAULT_ENTRY}).`,
		);
	}
	if (!statSync(entryPath).isFile()) {
		throw new Error(
			`package.json bin ${JSON.stringify(command)} entry ${JSON.stringify(source)} is not a file: ${entryPath}`,
		);
	}
	return entryPath;
}

/**
 * package.json `bin` as build entries, in declaration order. Object values are
 * source files built for the command named by their key; a string `bin` is the
 * source of a command named after the unscoped package name, and no `bin` builds
 * `src/cli.ts` under that name.
 *
 * Two commands cannot share one entry file: entries are compared by real path,
 * so `./src/cli.ts`, `src/../src/cli.ts`, and a symlink to `src/cli.ts` all
 * collide. Command names are compared case-insensitively, because `Tool` and
 * `tool` would be the same `bin/` file on a case-insensitive filesystem.
 */
export function resolveBinEntries(cwd: string, pkg: JsonObject): Array<BinEntry> {
	const bin = pkg.bin;
	let declared: Array<[command: string, source: JsonValue]>;
	if (bin === undefined || isString(bin)) {
		const name = pkg.name;
		if (name === undefined || !isString(name) || name === "") {
			throw new Error(
				`package.json is missing a name field.\n  Without an object bin, the unscoped package name is the command name, e.g. "bin": ${BIN_EXAMPLE}.`,
			);
		}
		declared = [[name.replace(/^@[^/]+\//, ""), bin ?? DEFAULT_ENTRY]];
	} else if (isJsonObject(bin) && Object.keys(bin).length > 0) {
		declared = Object.entries(bin);
	} else {
		throw new Error(
			`package.json bin must be a source entry path or a non-empty object mapping command names to source entries, e.g. ${BIN_EXAMPLE}.`,
		);
	}

	const commandByLowerName = new Map<string, string>();
	const commandByRealPath = new Map<string, string>();
	return declared.map(([command, source]) => {
		if (!isInstalledCommandName(command)) {
			throw new Error(
				`package.json bin key ${JSON.stringify(command)} is not a valid command name.\n  Use ${INSTALLED_COMMAND_NAME_RULE}.`,
			);
		}
		const sameName = commandByLowerName.get(command.toLowerCase());
		if (sameName !== undefined) {
			throw new Error(
				`package.json bin keys ${JSON.stringify(sameName)} and ${JSON.stringify(command)} differ only by case.\n  Command names become bin/ file names, which collide on case-insensitive filesystems; rename one of them.`,
			);
		}
		commandByLowerName.set(command.toLowerCase(), command);
		if (!isString(source)) {
			throw new Error(
				`package.json bin ${JSON.stringify(command)} must be a project-relative source entry path, e.g. ${JSON.stringify(DEFAULT_ENTRY)}.`,
			);
		}
		const entryPath = resolveEntryPath(cwd, command, source);
		const realPath = realpathSync(entryPath);
		const other = commandByRealPath.get(realPath);
		if (other !== undefined) {
			throw new Error(
				`package.json bin ${JSON.stringify(other)} and ${JSON.stringify(command)} both build ${realPath}.\n  Each command needs its own entry file; aliases of one entry are not supported.`,
			);
		}
		commandByRealPath.set(realPath, command);
		return { command, entryPath };
	});
}

/** Options of the programmatic {@link build}; `crust build` maps its flags onto them. */
export type BuildOptions = {
	/** Project root whose package.json `bin` and `crust` are read. Default: `process.cwd()`. */
	cwd?: string | undefined;
	/**
	 * `"package"` for a runtime package (a root-only JavaScript bundle that runs
	 * on the installed runtime) or `"binary"` for standalone executables in
	 * platform packages. Overrides package.json `crust.artifact`; one of the two
	 * is required.
	 */
	artifact?: ArtifactKind | undefined;
	/**
	 * Canonical compiler targets. Overrides package.json `crust.targets`; omit
	 * both to stage this machine's target only.
	 * Rejected for runtime packages. Known names are completion hints only; any
	 * string is checked at build time.
	 */
	targets?: ReadonlyArray<BunTarget | NodeTarget | (string & {})> | undefined;
	/** Env files inlining `PUBLIC_*` build-time constants, resolved against `cwd`. */
	envFiles?: ReadonlyArray<string> | undefined;
	/** Minify the output. Default: true. */
	minify?: boolean | undefined;
	/**
	 * Precompile Bun output to bytecode for faster startup. Default: true for bun binaries, false
	 * for bun runtime packages, whose bytecode runs only on the Bun build that compiled it (any
	 * other Bun runs the plain bundle shipped beside it); an explicit `true` is rejected for Node.
	 */
	bytecode?: boolean | undefined;
	/** Materialize Command Snapshots and run Extension build hooks before compiling. Default: true. */
	validate?: boolean | undefined;
	/**
	 * Run the project's own `tsc --noEmit` before building. Default: true; the build fails
	 * when it reports errors, or when `typescript` or the root `tsconfig.json` is missing.
	 */
	typecheck?: boolean | undefined;
	/**
	 * Extra arguments for the type check's `tsc --noEmit`, such as `["--runExternalCode"]`.
	 * Rejected when `typecheck` is false.
	 */
	tscArgs?: ReadonlyArray<string> | undefined;
	/**
	 * Receives each progress line `crust build` would print; silent when omitted. Warnings arrive as `"stderr"`.
	 * A throw rejects `build()`; on the closing summary lines `.crust/` already holds the new build.
	 */
	onLog?: ((line: string, stream: "stdout" | "stderr") => void) | undefined;
};

type PlanOptions = Omit<BuildOptions, "cwd" | "onLog">;

/** What {@link build} staged in `stageDir` (`<cwd>/.crust`). */
export type BuildResult = {
	stageDir: string;
	/** Generated package.json files, launchers, and compiled commands; see {@link BuildArtifact}. */
	artifacts: Array<BuildArtifact>;
	/** Extension build hook output per command; absent when `validate` was false. */
	reports?: Record<string, BuildReport>;
};

type CommonBuildPlan = DistributeBuildPlan & {
	runtimeSource: RuntimeSource;
	envFiles: Array<string>;
	bunPlugins: Array<string>;
	minify: boolean;
	bytecode: boolean;
	lazy: boolean;
	/** Ship `--help` and `--version` output rendered by the build (`crust.precompute`). */
	precompute: boolean;
	/** Run a Node package bundle with a V8 code cache (`crust.codeCache`). */
	codeCache: boolean;
};

/**
 * The publishable `.crust/` tree: a root-only runtime package, or a root
 * launcher package plus one platform package per binary target.
 */
type BuildPlan = CommonBuildPlan &
	(
		| { runtime: "bun"; artifact: "binary"; targets: Array<BunTarget> }
		| { runtime: "node"; artifact: "binary"; targets: Array<NodeTarget> }
		| { runtime: BuildRuntime; artifact: "package" }
	);

/** `option` (the `artifact` build option or `--artifact`) > package.json `crust.artifact`; no default. */
function resolveArtifact(option: ArtifactKind | undefined, config: CrustConfig): ArtifactKind {
	if (option !== undefined && !isArtifactKind(option)) {
		throw new Error(
			`Invalid artifact ${JSON.stringify(option)}. Valid artifacts: ${ARTIFACT_KINDS.join(", ")}`,
		);
	}
	const artifact = option ?? config.artifact;
	if (artifact === undefined) {
		throw new Error(
			`crust build needs an artifact kind: pass --artifact package|binary or set package.json "crust": { "artifact": "package" | "binary" }.\n` +
				"  package: one JavaScript bundle per command that runs on the consumer's installed runtime.\n" +
				"  binary: standalone executables in per-platform npm packages behind a Node launcher.",
		);
	}

	return artifact;
}

export function planBuild(options: PlanOptions, cwd: string): BuildPlan {
	const userPackageJson = readUserPackageJson(cwd);
	const config = readCrustConfig(userPackageJson);
	const { runtime, source: runtimeSource } = resolveBuildRuntime(userPackageJson, config);
	const artifact = resolveArtifact(options.artifact, config);
	const entries = resolveBinEntries(cwd, userPackageJson);
	validatePackageIdentity(userPackageJson, "package.json");
	const envFiles = resolveEnvFilePaths(cwd, options.envFiles);
	const bunPlugins = config.bunPlugins ?? [];
	const external = config.external ?? [];

	if (artifact === "package" && options.targets?.length) {
		throw new Error(
			"--target cannot be used with runtime packages (artifact package).\n  A runtime package is one portable JavaScript bundle; drop --target or use artifact binary.",
		);
	}
	// crust.targets and crust.external that do not apply to an artifact chosen by the
	// option are ignored; they conflict only with crust.artifact itself.
	if (config.artifact === "package" && config.targets !== undefined) {
		throw new Error(
			'package.json crust.targets is not supported for runtime packages (artifact package).\n  A runtime package is one portable JavaScript bundle; remove crust.targets or set "artifact": "binary".',
		);
	}
	if (options.bytecode && runtime !== "bun") {
		throw new Error(
			`--bytecode is not supported with the ${runtime} runtime.\n  Bytecode is Bun's JavaScriptCore format; Node cannot use it. Drop the flag.`,
		);
	}
	if (runtime === "node" && artifact === "binary" && bunPlugins.length > 0) {
		throw new Error(
			"package.json crust.bunPlugins is not supported for node standalone binaries.\n  Remove crust.bunPlugins, or use artifact package or the bun runtime.",
		);
	}
	validateExternal(external, userPackageJson, config.artifact);

	const stageDir = resolve(cwd, CRUST_DIR);
	const common = {
		cwd,
		userPackageJson,
		runtimeSource,
		entries,
		envFiles,
		bunPlugins,
		include: config.include ?? [],
		external: artifact === "package" ? external : [],
		outDir: join(stageDir, "artifacts"),
		stageDir,
		validate: options.validate ?? true,
		minify: options.minify ?? true,
		bytecode: runtime === "bun" && (options.bytecode ?? artifact === "binary"),
		lazy: config.lazy ?? true,
		precompute: config.precompute ?? true,
		codeCache: config.codeCache ?? true,
	};

	if (artifact === "package") {
		return { ...common, runtime, artifact };
	}
	// No names means this machine's target; a release stages crust.targets (`crust publish` checks).
	const targetInputs = options.targets?.length ? options.targets : config.targets;
	if (runtime === "bun") {
		return {
			...common,
			runtime,
			artifact,
			targets: resolveTargets(BUN_TARGETS, targetInputs),
		};
	}
	return {
		...common,
		runtime,
		artifact,
		targets: resolveTargets(NODE_TARGETS, targetInputs),
	};
}

/** The asset key under which a Node single executable carries its precomputed outputs. */
const PRECOMPUTED_SEA_ASSET = "crust-precomputed-output";

/** A Node binary command's Bun bundle and the single-executable assets built with it. */
type NodeBinaryBundle = { bundle: string; assets: Record<string, string> };

/** Each command's argvs whose output the build precomputes; absent when the snapshots did not run. */
type PrecomputeArgvs = Map<string, Array<Array<string>>> | undefined;

type SelectedCompilers = {
	/** Bun runner for Command Snapshots. */
	snapshotRunner: BuildRunner;
	/** Stages the distribution with the compilers selected here. */
	stage: (
		reports: Record<string, BuildReport> | undefined,
		argvs: PrecomputeArgvs,
	) => Promise<Array<BuildArtifact>>;
};

/**
 * Why a binary build runs no precompute passes on this machine. On Windows the check never prints
 * the text, and the pass executable would need the `.exe` the build does not give it.
 */
const BINARY_PRECOMPUTE_WINDOWS = "binaries are not precomputed on a Windows build machine";

const precomputeLine = (command: string, result: string | number) =>
	`    ${dim("Precomputed:")} ${typeof result === "number" ? `${result} output(s) of --help and --version for ${command}` : `off for ${command}: ${result}`}`;

/**
 * What every form needs before precomputing `command`: its argvs, the `@crustjs/utils/terminal`
 * the check imports, and a scratch directory; or the reason precomputation is off.
 */
async function precomputeSetup(
	command: string,
	entry: string,
	plan: BuildPlan,
	runner: BuildRunner,
	argvs: PrecomputeArgvs,
): Promise<{ argvs: Array<Array<string>>; terminal: string; scratch: string } | string> {
	const commandArgvs = argvs?.get(command);
	if (!plan.precompute) {
		return "crust.precompute is false";
	}
	if (commandArgvs === undefined) {
		return "--no-validate skips the Command Snapshot";
	}
	const terminal = await resolveTerminalModule(entry, runner);
	if (terminal === undefined) {
		return "@crustjs/utils/terminal cannot be resolved from the entry's @crustjs/core";
	}
	// In the lock directory: inside the project, removed with the lock, never published.
	const scratch = join(dirname(plan.stageDir), "precompute");
	mkdirSync(scratch, { recursive: true });
	// The check is imported for its side effects only, and a project's `"sideEffects": false`
	// lets Bun drop such an import. The nearest package.json with a name decides (Bun 1.4.0 to
	// 1.4.5 ignore one without), so the check gets its own.
	writeFileSync(
		join(scratch, "package.json"),
		'{ "name": "crust-precomputed-check", "private": true, "sideEffects": true }\n',
	);
	return { argvs: commandArgvs, terminal, scratch };
}

/**
 * `settings` with the command modules of `entry` that load on first use (`crust.lazy`), after
 * printing them and each command module kept eager; without any when lazy loading is off or
 * `--no-validate` promises not to import the project's modules.
 */
async function withLazyCommands<S extends BundleSettings & { validate: boolean }>(
	target: "bun" | "node",
	entry: string,
	settings: S,
	runner: BuildRunner,
	io: LineIO,
): Promise<S> {
	if (!settings.lazy || !settings.validate) {
		return settings;
	}
	const { modules, kept } = await discoverLazyCommands(target, entry, settings, runner);
	for (const reason of kept) {
		io.stdout(`    ${dim("Kept eager:")} ${reason}`);
	}
	const files = Object.keys(modules).map((file) => relative(settings.cwd, file));
	if (files.length === 0) {
		return settings;
	}
	io.stdout(
		`    ${dim("Lazy commands:")} ${files.length} module(s) loaded on use: ${files.join(", ")}`,
	);
	return { ...settings, lazyCommands: modules };
}

const codeCacheLine = (command: string, reason: string | undefined) =>
	`    ${dim("Code cache:")} ${reason === undefined ? `on for ${command}` : `off for ${command}: ${reason}`}`;

const bytecodeLine = (command: string, reason: string | undefined) =>
	`    ${dim("Bytecode:")} ${reason === undefined ? `on for ${command}` : `off for ${command}: ${reason}`}`;

/**
 * Bundles a runtime package entry to `outfile`; with precomputation, the bundle imports a check
 * first and its `--help` and `--version` outputs are written beside it ({@link precomputeOutputs}).
 * Whenever precomputation is off the bundle is built as without it, and the line says why. A Node
 * bundle that can run as a script gets a code cache launcher ({@link installCodeCacheLauncher}),
 * and with `--bytecode` a Bun bundle that can run in a function gets a bytecode launcher
 * ({@link installBytecodeLauncher}); any other is built as without it, and its line says why.
 */
async function buildPackageBundle(
	target: "bun" | "node",
	entry: string,
	outfile: string,
	plan: BuildPlan,
	runner: BuildRunner,
	argvs: PrecomputeArgvs,
	io: LineIO,
): Promise<void> {
	const command = basename(outfile, ".js");
	const settings = await withLazyCommands(target, entry, plan, runner, io);
	let codeCacheOff = !plan.codeCache
		? "crust.codeCache is false"
		: plan.external.length > 0
			? "crust.external splits the bundle into chunk files"
			: undefined;
	const codeCache = target === "node" && codeCacheOff === undefined;
	const bytecode = target === "bun" && plan.bytecode;
	let bytecodeOff =
		plan.external.length > 0 ? "crust.external splits the bundle into chunk files" : undefined;
	const scriptPath = join(dirname(outfile), `_${basename(outfile)}`);
	let chunks = 0;
	/**
	 * Builds the bundle with `entryPrefix` first: in the launcher when the bundle runs with a code
	 * cache, so precomputed output never reads the bundle; in the bundle otherwise.
	 */
	const bundle = async (entryPrefix?: string): Promise<void> => {
		if (codeCache) {
			try {
				await execScriptBuild(target, entry, outfile, settings, runner, undefined, true);
				codeCacheOff = await installCodeCacheLauncher(outfile, async (launcherEntry) => {
					await execScriptBuild(
						"node",
						launcherEntry,
						outfile,
						{ ...plan, bunPlugins: [], external: [] },
						runner,
						entryPrefix,
					);
				});
			} catch {
				// The build below reports the entry's own errors.
				codeCacheOff = "the entry does not build with import.meta replaced";
				rmSync(scriptPath, { force: true });
			}
			if (codeCacheOff === undefined) {
				return;
			}
		}
		if (bytecode && plan.external.length === 0) {
			try {
				bytecodeOff = await installBytecodeLauncher(
					outfile,
					entry,
					settings.cwd,
					plan.minify,
					runner,
					(bundlePath) =>
						execScriptBuild(target, entry, bundlePath, settings, runner, undefined, true, true),
					async (launcherEntry) => {
						await execScriptBuild(
							target,
							launcherEntry,
							outfile,
							{ ...plan, bunPlugins: [], external: [], lazy: false },
							runner,
							entryPrefix,
						);
					},
				);
			} catch (error) {
				// The build below reports the entry's own errors.
				bytecodeOff = `its bytecode build failed (${(error instanceof Error ? error.message : String(error)).split("\n")[0]})`;
			}
			if (bytecodeOff === undefined) {
				return;
			}
		}
		chunks = await execScriptBuild(target, entry, outfile, settings, runner, entryPrefix);
	};
	const precomputed = async (): Promise<number | string> => {
		const setup = await precomputeSetup(command, entry, plan, runner, argvs);
		if (typeof setup === "string") {
			return setup;
		}
		// The entry's static imports of externals and shared chunks evaluate before its own code, so
		// the check would follow whatever they print or do, which the app's output then repeats.
		if (plan.external.length > 0) {
			return "crust.external splits the bundle, whose imports run before the check";
		}
		let runtime: PrecomputeRuntime;
		if (target === "bun") {
			runtime = bunPrecomputeRuntime(runner);
		} else {
			const node = which("node");
			if (node === null) {
				return "node is not on PATH to run the bundle";
			}
			runtime = { command: node, preloadFlag: "--import", env: {} };
		}
		const check = join(setup.scratch, `${command}.check.js`);
		const sidecar = precomputedSidecarName(command);
		writeFileSync(check, precomputedCheckSource(setup.terminal, { sidecar }));
		try {
			await bundle(`import ${JSON.stringify(check)};`);
		} catch {
			// The build without the check below reports the entry's own errors.
			return "the entry does not build with the check";
		}
		if (!readFileSync(outfile, "utf8").includes(sidecar)) {
			return "a crust.bunPlugins onLoad hook replaced the entry";
		}
		const outputs = await precomputeOutputs(
			outfile,
			dirname(dirname(outfile)),
			setup.argvs,
			plan.cwd,
			runtime,
			runner.env,
			setup.scratch,
		);
		if (typeof outputs === "string") {
			return outputs;
		}
		writeFileSync(join(dirname(outfile), sidecar), precomputedOutputsJson(outputs));
		return outputs.size;
	};
	const result = await precomputed();
	if (typeof result === "string") {
		await bundle();
	}
	io.stdout(precomputeLine(command, result));
	if (target === "node") {
		io.stdout(codeCacheLine(command, codeCacheOff));
	}
	if (bytecode) {
		io.stdout(bytecodeLine(command, bytecodeOff));
	}
	if (chunks > 0) {
		io.stdout(`    ${dim("Lazy:")} ${chunks} chunk(s) loaded on use`);
	}
}

/**
 * Whether a Bun binary for `target` runs the JavaScript the passes ran. Bun builds
 * `process.platform` and `process.arch` into a compiled executable as constants, where the
 * platform pass B reports cannot reach them, so only a binary for the build machine's own
 * platform and architecture (any libc) is shown to print the passes' text.
 */
function runsOnBuildMachine(target: BunTarget): boolean {
	const { os, cpu } = BUN_TARGETS.info[target];
	return os === process.platform && cpu === process.arch;
}

/**
 * Prepares the precomputed output of a Bun binary's `command`; returns the entry prefix the
 * targets {@link runsOnBuildMachine} compile with, or undefined when precomputation is off (the
 * line says why). The outputs are embedded in the executable as a file the check reads only for
 * `--help` and `--version`. The passes run a host-target executable compiled like the shipped
 * ones, from a copy of the staged root package (which holds the same artifact directories as a
 * platform `bin/`), with the embedded outputs empty so it runs the app; the shipped executables
 * differ only in that file's content and its embedded name.
 */
async function prepareBinaryPrecompute(
	command: string,
	entry: string,
	plan: Extract<BuildPlan, { runtime: "bun"; artifact: "binary" }>,
	runner: BuildRunner,
	argvs: PrecomputeArgvs,
	io: LineIO,
	settings: BundleSettings,
): Promise<string | undefined> {
	const precomputed = async (): Promise<string | { prefix: string; size: number }> => {
		const setup = await precomputeSetup(command, entry, plan, runner, argvs);
		if (typeof setup === "string") {
			return setup;
		}
		if (process.platform === "win32") {
			return BINARY_PRECOMPUTE_WINDOWS;
		}
		const host = hostTarget(BUN_TARGETS);
		if (host === null) {
			return "the build machine runs no Bun binary target";
		}
		if (!plan.targets.some(runsOnBuildMachine)) {
			return "no target is the build machine's platform and architecture, which Bun builds into the binary";
		}
		const outputsFile = join(setup.scratch, `${command}.outputs.json`);
		writeFileSync(outputsFile, "{}");
		const check = join(setup.scratch, `${command}.check.js`);
		writeFileSync(check, precomputedCheckSource(setup.terminal, { embedded: outputsFile }));
		const prefix = `import ${JSON.stringify(check)};`;
		const passDir = mkdtempSync(join(setup.scratch, `${command}-binary-`));
		// Bun builds the file name into the executable (`process.argv[1]`, `import.meta`), so the
		// second pass runs its own build under another name, kept out of pass A's package.
		const isolatedDir = mkdtempSync(join(setup.scratch, `${command}-isolated-`));
		try {
			cpSync(join(plan.stageDir, "root"), passDir, { recursive: true, verbatimSymlinks: true });
			const executable = join(passDir, command);
			const isolatedExecutable = join(isolatedDir, `isolated-${command}`);
			try {
				await Promise.all(
					[executable, isolatedExecutable].map((outfile) =>
						execBuild(entry, outfile, host, settings, runner, prefix),
					),
				);
			} catch {
				// The target builds without the check report the entry's own errors.
				return "the entry does not build with the check";
			}
			// The embedded file's name is in the executable only when the check made it in.
			if (!readFileSync(executable).includes(`${command}.outputs`)) {
				return "a crust.bunPlugins onLoad hook replaced the entry";
			}
			const outputs = await precomputeOutputs(
				executable,
				passDir,
				setup.argvs,
				plan.cwd,
				{ command: undefined, preloadFlag: "--preload", env: {} },
				runner.env,
				setup.scratch,
				isolatedExecutable,
			);
			if (typeof outputs === "string") {
				return outputs;
			}
			writeFileSync(outputsFile, precomputedOutputsJson(outputs));
			return { prefix, size: outputs.size };
		} finally {
			rmSync(passDir, { recursive: true, force: true });
			rmSync(isolatedDir, { recursive: true, force: true });
		}
	};
	const result = await precomputed();
	io.stdout(precomputeLine(command, typeof result === "string" ? result : result.size));
	return typeof result === "string" ? undefined : result.prefix;
}

/**
 * Selects every compiler the build uses, once, before anything is staged, so a
 * missing tool or an engines mismatch fails before any work. Binaries use
 * the selected compiler's own version (`resolveBinaryCompiler`, or
 * `resolveNodeBinaryCompiler` with tsdown's requirements for node, whose
 * targets' embedded Node binaries are also provisioned here); runtime
 * packages are bundled by Bun and embed no runtime, so engines stay a consumer
 * requirement there and are not checked against the bundler.
 */
async function selectCompilers(plan: BuildPlan, io: LineIO): Promise<SelectedCompilers> {
	if (plan.artifact === "package") {
		const runner = resolveBunBuildRunner();
		const target = plan.runtime === "bun" ? "bun" : "node";
		return {
			snapshotRunner: runner,
			stage: (reports, argvs) =>
				runDistributeBuild(
					plan,
					{
						execute: (entry, outfile) =>
							buildPackageBundle(target, entry, outfile, plan, runner, argvs, io),
					},
					io,
					reports,
				),
		};
	}

	const printCompiler = (compiler: BuildCompiler) =>
		io.stdout(
			`${dim("Compiler:")} ${compiler.runtime} ${compiler.version} ${dim(`(${compiler.runner.command})`)}`,
		);
	if (plan.runtime === "node") {
		const compiler = await resolveNodeBinaryCompiler(plan.userPackageJson, plan.cwd);
		printCompiler(compiler);
		// Downloads and unpacks each target's Node now, so a missing tar/xz/unzip keeps the stage.
		const useCodeCache = await provisionNodeExeTargets(plan.targets, plan.cwd, compiler);
		io.stdout(`${dim("Code cache:")} ${formatCodeCache(useCodeCache)}`);
		// Bun bundles every command before tsdown, even without Command Snapshots.
		const bunRunner = resolveBunBuildRunner();
		return {
			snapshotRunner: bunRunner,
			stage: async (reports, argvs) => {
				// The Bun bundle does not depend on the target: build it once per command.
				const bundleDir = await mkdtemp(join(tmpdir(), "crust-node-bundle-"));
				const bundles = new Map<string, Promise<NodeBinaryBundle>>();
				const settings = { ...plan, bunPlugins: [], external: [] };
				const buildExecutable = (
					{ bundle, assets }: NodeBinaryBundle,
					outfile: string,
					target: NodeTarget,
				) =>
					execNodeBinaryBuild(
						bundle,
						outfile,
						target,
						plan,
						compiler,
						io.stderr,
						useCodeCache[target] === true,
						assets,
					);
				/**
				 * The command's bundle, with the check and its outputs as a single-executable asset when
				 * precomputed. The passes run a host executable built from it with the asset `{}`.
				 */
				const prepare = async (entry: string, bundle: string): Promise<NodeBinaryBundle> => {
					const command = plan.entries.find(({ entryPath }) => entryPath === entry)?.command ?? "";
					const entrySettings = await withLazyCommands("node", entry, settings, bunRunner, io);
					const precomputed = async (): Promise<string | NodeBinaryBundle> => {
						const setup = await precomputeSetup(command, entry, plan, bunRunner, argvs);
						if (typeof setup === "string") {
							return setup;
						}
						if (process.platform === "win32") {
							return BINARY_PRECOMPUTE_WINDOWS;
						}
						const host = hostTarget(NODE_TARGETS);
						if (host === null) {
							return "the build machine runs no Node binary target";
						}
						const outputsFile = join(setup.scratch, `${command}.outputs.json`);
						writeFileSync(outputsFile, "{}");
						const check = join(setup.scratch, `${command}.check.js`);
						writeFileSync(
							check,
							precomputedCheckSource(setup.terminal, { seaAsset: PRECOMPUTED_SEA_ASSET }),
						);
						const prefixed: NodeBinaryBundle = {
							bundle,
							assets: { [PRECOMPUTED_SEA_ASSET]: outputsFile },
						};
						const passDir = mkdtempSync(join(setup.scratch, `${command}-binary-`));
						try {
							try {
								await execScriptBuild(
									"node",
									entry,
									bundle,
									entrySettings,
									bunRunner,
									`import ${JSON.stringify(check)};`,
								);
								if (!readFileSync(bundle, "utf8").includes(PRECOMPUTED_SEA_ASSET)) {
									return "a crust.bunPlugins onLoad hook replaced the entry";
								}
								cpSync(join(plan.stageDir, "root"), passDir, {
									recursive: true,
									verbatimSymlinks: true,
								});
								await buildExecutable(prefixed, join(passDir, command), host);
							} catch {
								// The build without the check reports the entry's own errors.
								return "the entry does not build with the check";
							}
							const outputs = await precomputeOutputs(
								join(passDir, command),
								passDir,
								setup.argvs,
								plan.cwd,
								{ command: undefined, preloadFlag: "--require", env: {} },
								bunRunner.env,
								setup.scratch,
							);
							if (typeof outputs === "string") {
								return outputs;
							}
							writeFileSync(outputsFile, precomputedOutputsJson(outputs));
							io.stdout(precomputeLine(command, outputs.size));
							return prefixed;
						} finally {
							rmSync(passDir, { recursive: true, force: true });
						}
					};
					const result = await precomputed();
					if (typeof result !== "string") {
						return result;
					}
					io.stdout(precomputeLine(command, result));
					await execScriptBuild("node", entry, bundle, entrySettings, bunRunner);
					return { bundle, assets: {} };
				};
				const distribution: Distribution<NodeTarget> = {
					table: NODE_TARGETS,
					targets: plan.targets,
					embeddedRuntimeVersion: compiler.version,
					execute: async (entry, outfile, target) => {
						let prepared = bundles.get(entry);
						if (prepared === undefined) {
							prepared = prepare(resolve(plan.cwd, entry), join(bundleDir, `${bundles.size}.mjs`));
							bundles.set(entry, prepared);
						}
						await buildExecutable(await prepared, outfile, target);
					},
				};
				try {
					return await runDistributeBuild(plan, distribution, io, reports);
				} finally {
					await rm(bundleDir, { recursive: true, force: true });
				}
			},
		};
	}
	const compiler: BuildCompiler = await resolveBinaryCompiler(plan.userPackageJson, plan.cwd);
	printCompiler(compiler);
	assertTargetsBuildableWithoutBun(plan.targets, compiler.runner);
	return {
		snapshotRunner: compiler.runner,
		stage: (reports, argvs) => {
			// Per command, once, on its first target: the staged root package exists by then.
			const prefixes = new Map<string, Promise<string | undefined>>();
			const entrySettings = new Map<string, Promise<BundleSettings>>();
			const distribution: Distribution<BunTarget> = {
				table: BUN_TARGETS,
				targets: plan.targets,
				embeddedRuntimeVersion: compiler.version,
				execute: async (entry, outfile, target) => {
					let settings = entrySettings.get(entry);
					if (settings === undefined) {
						settings = withLazyCommands("bun", entry, plan, compiler.runner, io);
						entrySettings.set(entry, settings);
					}
					const command = plan.entries.find(({ entryPath }) => entryPath === entry)?.command;
					let prefix = prefixes.get(entry);
					if (prefix === undefined) {
						prefix =
							command === undefined
								? Promise.resolve(undefined)
								: prepareBinaryPrecompute(
										command,
										entry,
										plan,
										compiler.runner,
										argvs,
										io,
										await settings,
									);
						prefixes.set(entry, prefix);
					}
					let targetPrefix = await prefix;
					if (targetPrefix !== undefined && command !== undefined && !runsOnBuildMachine(target)) {
						targetPrefix = undefined;
						io.stdout(
							precomputeLine(
								command,
								`Bun builds the platform and architecture into a ${BUN_TARGETS.info[target].alias} binary, which the build machine cannot run`,
							),
						);
					}
					const chunks = await execBuild(
						entry,
						outfile,
						target,
						await settings,
						compiler.runner,
						targetPrefix,
					);
					if (chunks > 0) {
						io.stdout(`    ${dim("Lazy:")} ${chunks} chunk(s) loaded on use`);
					}
				},
			};
			return runDistributeBuild(plan, distribution, io, reports);
		},
	};
}

/**
 * Prepares every entry's Command Snapshot and checks that its root command is
 * named after the bin key, then merges the Extension build hook output into
 * `plan.outDir`. Each entry's hooks write into their own temporary directory;
 * the merge fails on any path two entries both write. Returns each command's
 * Build Report and the argvs whose output the build may precompute.
 */
async function prepareEntries(
	plan: BuildPlan,
	io: LineIO,
	runner: BuildRunner,
): Promise<{ reports: Record<string, BuildReport>; argvs: NonNullable<PrecomputeArgvs> }> {
	const owners = new Map<string, ArtifactOwner>();
	const reports: Record<string, BuildReport> = {};
	const argvs: NonNullable<PrecomputeArgvs> = new Map();
	for (const { command, entryPath } of plan.entries) {
		const entryOutDir = await mkdtemp(join(tmpdir(), "crust-artifacts-"));
		try {
			const { snapshot, build: report } = await buildEntrypoint(
				entryPath,
				entryOutDir,
				plan.envFiles,
				io,
				plan.cwd,
				runner,
			);
			if (snapshot.meta.name !== command) {
				throw new Error(
					`package.json bin ${JSON.stringify(command)} builds ${entryPath}, whose root command is named ${JSON.stringify(snapshot.meta.name)}.\n` +
						"  The installed command, help, man pages, and skills use the root command name, so new Crust(name) must match the bin key; rename one of them.",
				);
			}
			printBuildReport(command, report, io.stdout);
			mergeEntryArtifacts(entryOutDir, plan.outDir, command, owners);
			reports[command] = report;
			argvs.set(command, precomputedArgvs(snapshot));
		} finally {
			rmSync(entryOutDir, { recursive: true, force: true });
		}
	}
	return { reports, argvs };
}

const lines = (text: string) => (text.trim() ? text.trimEnd().split(/\r?\n/) : []);

/**
 * Runs the TypeScript that `cwd` resolves (`tsc --noEmit`) on the project's root
 * `tsconfig.json`; throws with its output on errors. tsc would otherwise look for
 * a tsconfig.json in parent directories, so the root one is required.
 */
async function typecheckProject(
	cwd: string,
	io: LineIO,
	extra: ReadonlyArray<string>,
): Promise<void> {
	const skip = "pass --no-typecheck to build without type checking";
	if (!existsSync(join(cwd, "tsconfig.json"))) {
		throw new Error(
			`crust build type-checks the project with tsc --noEmit, but ${cwd} has no tsconfig.json.\n  Add one, or ${skip}.`,
		);
	}
	let manifestPath: string;
	try {
		manifestPath = createRequire(join(cwd, "package.json")).resolve("typescript/package.json");
	} catch (error) {
		throw new Error(
			`crust build type-checks the project with tsc --noEmit, but typescript is not installed in ${cwd}.\n  Install it as a devDependency, or ${skip}.`,
			{ cause: error },
		);
	}
	const manifest = parseJsonText(readFileSync(manifestPath, "utf8"));
	const bin = isJsonObject(manifest) ? manifest.bin : undefined;
	if (!isJsonObject(bin) || typeof bin.tsc !== "string") {
		throw new Error(
			`crust build type-checks the project with tsc --noEmit, but ${manifestPath} has no string bin.tsc field.\n  Reinstall typescript, or ${skip}.`,
		);
	}
	const tsc = join(dirname(manifestPath), bin.tsc);
	const args = ["--noEmit", ...extra];
	// The version is only logged, so a manifest without one still type-checks.
	const version =
		isJsonObject(manifest) && typeof manifest.version === "string" ? ` ${manifest.version}` : "";
	io.stdout(`${dim("Type check:")} typescript${version} ${dim(`(tsc ${args.join(" ")})`)}`);
	// bin/tsc is a JavaScript launcher (TypeScript 7's starts its native compiler).
	const runner = resolveBunBuildRunner();
	const result = await runProcess(runner.command, [tsc, ...args], {
		env: runner.env,
		cwd,
		stdio: "collect",
	});
	if (result.exitCode !== 0) {
		const output = processOutput(result);
		throw new Error(
			`Type check failed${output ? `:\n${output}` : ""}\n  Fix the errors, or ${skip}.`,
		);
	}
	// Silent unless an argument after `--` asks tsc to print, such as `--listFiles`. Each line
	// goes to the stream tsc wrote it on.
	for (const line of lines(result.stderr)) {
		io.stderr(line);
	}
	for (const line of lines(result.stdout)) {
		io.stdout(line);
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Build command
// ────────────────────────────────────────────────────────────────────────────

/**
 * Stages the publishable npm tree in `<cwd>/.crust` for one runtime/artifact
 * combination: a root package with one `bin/<command>.js` per package.json
 * `bin` entry, each the command's bundle (artifact `package`) or a Node
 * launcher (artifact `binary`), plus for binaries one platform package per
 * target holding one executable per command. Command names and source entries
 * come from `bin`; the runtime, artifact, Bun plugins, extra directories, and
 * external dependencies from package.json `crust`. The project's own
 * `tsc --noEmit` runs first unless `typecheck` is false. The type check,
 * bundling, and Command Snapshots run in bun subprocesses (bun on PATH, or the
 * running Bun executable), so this works under Node as well when Bun is installed; Node
 * binaries need a node on PATH that Crust's tsdown can build executables with.
 *
 * Throws on any failure, leaving the previous `.crust/` stage untouched: the
 * tree is staged in `.crust.lock/stage` and replaces `.crust/` only once the
 * build succeeds. Overlapping calls for the same real project directory are
 * rejected across processes before staging. An interrupted process may leave
 * `.crust.lock`; remove it only when no build is running, after moving
 * `.crust.lock/previous` back to `.crust/` if `.crust/` is missing.
 */
export async function build(options: BuildOptions = {}): Promise<BuildResult> {
	const cwd = resolve(options.cwd ?? process.cwd());
	const project = realpathSync(cwd);
	// Outside the stage so replacing .crust cannot release another process's exclusion.
	const lockDir = join(project, `${CRUST_DIR}.lock`);
	try {
		mkdirSync(lockDir);
	} catch (error) {
		if (!isErrnoException(error) || error.code !== "EEXIST") {
			throw error;
		}
		const previous = join(lockDir, "previous");
		const stageDir = join(project, CRUST_DIR);
		// A process killed between the two swap renames leaves the previous build only in the lock.
		const restore =
			existsSync(previous) && !existsSync(stageDir)
				? `\n  It holds the previous build: move ${previous} back to ${stageDir} first.`
				: "";
		throw new Error(
			`crust build is already building ${project}, or an interrupted build left its lock.\n` +
				`  Remove ${lockDir} only after confirming no build is running.${restore}`,
			{ cause: error },
		);
	}
	// Set when the lock holds the only copy of the previous build.
	let keepLock = false;
	try {
		const staging = join(lockDir, "stage");
		const planned = planBuild(options, cwd);
		const stageDir = planned.stageDir;
		const plan: BuildPlan = { ...planned, stageDir: staging, outDir: join(staging, "artifacts") };
		// Paths are reported where they end up once `staging` replaces .crust/. A function
		// replacement keeps `$&` and other `$` patterns in the project path literal.
		const staged = (text: string) => text.replaceAll(staging, () => stageDir);
		const onLog = options.onLog ?? (() => {});
		const io: LineIO = {
			stdout: (line) => onLog(staged(line), "stdout"),
			stderr: (line) => onLog(staged(line), "stderr"),
		};
		io.stdout(`${dim("Runtime:")} ${plan.runtime} ${dim(`(${plan.runtimeSource})`)}`);
		io.stdout(`${dim("Artifact:")} ${plan.artifact}`);
		for (const { entryPath } of plan.entries) {
			// The build writes its own shebang; the entry's still decides what a linked command starts.
			const named = /^#![^\n]*\b(bun|node)\b/.exec(readFileSync(entryPath, "utf8"))?.[1];
			if (named !== undefined && named !== plan.runtime) {
				io.stderr(
					`${yellow("Warning:")} ${entryPath} starts with a ${named} shebang but crust.runtime is "${plan.runtime}". The build targets ${plan.runtime}; a linked command (npm link) still starts ${named}.`,
				);
			}
		}
		const tscArgs = options.tscArgs ?? [];
		if (options.typecheck ?? true) {
			await typecheckProject(cwd, io, tscArgs);
		} else if (tscArgs.length > 0) {
			throw new Error(
				`Arguments for tsc were given (${tscArgs.join(" ")}), but --no-typecheck skips the type check.\n  Drop --no-typecheck, or drop the arguments after --.`,
			);
		}
		const compilers = await selectCompilers(plan, io);
		// validate: false skips the snapshots (and so the name check and hooks), not the bin validation above.
		const prepared = plan.validate
			? await prepareEntries(plan, io, compilers.snapshotRunner)
			: undefined;
		const reports = prepared?.reports;
		const artifacts = await compilers.stage(reports, prepared?.argvs);
		// The previous stage is moved aside, not deleted, so a failed swap can put it back.
		const previous = join(lockDir, "previous");
		const hadStage = existsSync(stageDir);
		if (hadStage) {
			renameSync(stageDir, previous);
		}
		try {
			renameSync(staging, stageDir);
		} catch (error) {
			if (!hadStage) {
				throw error;
			}
			try {
				renameSync(previous, stageDir);
			} catch {
				keepLock = true;
				throw new Error(
					`Could not replace ${stageDir}, nor restore the previous build, which is kept in ${previous}.\n` +
						`  Move it back to ${stageDir}, then remove ${lockDir}.`,
					{ cause: error },
				);
			}
			throw error;
		}
		// Printed only once the new tree is .crust/, so a failed swap never follows a success line.
		const packageDirs = artifacts
			.filter(({ kind }) => kind === "package-json")
			.map(({ path }) => dirname(path));
		io.stdout(
			`\n${green("✓")} Staged ${bold(`${packageDirs.length}`)} npm package(s) successfully:`,
		);
		for (const dir of packageDirs) {
			io.stdout(`  ${dir}`);
		}
		io.stdout(`\n${dim("Manifest:")} ${join(stageDir, "manifest.json")}`);
		const result: BuildResult = {
			stageDir,
			artifacts: artifacts.map((artifact) => ({ ...artifact, path: staged(artifact.path) })),
		};
		if (reports) {
			result.reports = reports;
		}
		return result;
	} finally {
		if (!keepLock) {
			rmSync(lockDir, { recursive: true, force: true });
		}
	}
}
