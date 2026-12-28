import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { bold, dim, green, yellow } from "@crustjs/style";
import { isErrnoException } from "@crustjs/utils/error";
import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";
import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { isWithin, resolvesThrough } from "@crustjs/utils/path";
import { runProcess } from "@crustjs/utils/process";
import type { BuildReport } from "crustjs";
import { satisfies } from "verkit";

import { ARTIFACT_KINDS } from "./artifact-kinds.ts";
import type { ArtifactKind } from "./artifact-kinds.ts";
import { mergeEntryArtifacts } from "./artifacts.ts";
import type { ArtifactOwner } from "./artifacts.ts";
import { commandTreeLines, formatDuration, generatedLines, stepLine } from "./build-output.ts";
import { installBytecodeLauncher } from "./bun-bytecode.ts";
import { DEFINE_ENV_KEY, execBuild, execScriptBuild } from "./bundle.ts";
import type { BunTrim } from "./bundle.ts";
import { installCodeCacheLauncher } from "./code-cache.ts";
import { processOutput, resolveBinaryCompiler, resolveBunBuildRunner } from "./compilers.ts";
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
	BundleOutput,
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

/** Also mirrored by `schema/package.json`; build.test.ts guards against drift. */
export const CRUST_CONFIG_KEYS = [
	"runtime",
	"artifact",
	"targets",
	"bunPlugins",
	"include",
	"external",
	"codeCache",
	"define",
	"aot",
	"trim",
] as const;

/** A build-time constant's value: a JSON scalar. */
type DefineValue = string | number | boolean | null;

/** The `crust` block of the user's package.json, shape-validated. */
type CrustConfig = {
	runtime?: BuildRuntime;
	artifact?: ArtifactKind;
	targets?: Array<string>;
	bunPlugins?: Array<string>;
	include?: Array<string>;
	external?: Array<string>;
	codeCache?: boolean;
	aot?: boolean;
	trim?: BunTrim;
	define?: Record<string, DefineValue>;
};

function isDefineValue(value: unknown): value is DefineValue {
	return (
		value === null ||
		typeof value === "string" ||
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value))
	);
}

function isDefine(value: JsonValue): value is JsonObject & Record<string, DefineValue> {
	return isJsonObject(value) && Object.values(value).every(isDefineValue);
}

function isBuildRuntime(value: JsonValue): value is BuildRuntime {
	return typeof value === "string" && BUILD_RUNTIMES.some((runtime) => runtime === value);
}

function isArtifactKind(value: JsonValue): value is ArtifactKind {
	return typeof value === "string" && ARTIFACT_KINDS.some((kind) => kind === value);
}

function isString(value: JsonValue): value is string {
	return typeof value === "string";
}

function isTrim(value: JsonValue): value is JsonValue & BunTrim {
	return (
		typeof value === "boolean" ||
		(isJsonObject(value) &&
			Object.entries(value).every(([key, item]) =>
				key === "log"
					? typeof item === "boolean"
					: (key === "allow" || key === "remove" || key === "locales") && isStringArray(item),
			))
	);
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
	if (crust.aot !== undefined) {
		if (typeof crust.aot !== "boolean") {
			throw new Error("package.json crust.aot must be true or false.");
		}
		config.aot = crust.aot;
	}
	if (crust.trim !== undefined) {
		if (!isTrim(crust.trim)) {
			throw new Error(
				"package.json crust.trim must be a boolean or an object with allow, remove, locales (string arrays) and log (boolean), all optional.",
			);
		}
		config.trim = crust.trim;
	}
	if (crust.codeCache !== undefined) {
		if (typeof crust.codeCache !== "boolean") {
			throw new Error(
				`package.json crust.codeCache must be true or false, got ${JSON.stringify(crust.codeCache)}.`,
			);
		}
		config.codeCache = crust.codeCache;
	}
	if (crust.define !== undefined) {
		if (!isDefine(crust.define)) {
			throw new Error(
				'package.json crust.define must be an object whose keys are expressions to replace and whose values are strings, numbers, booleans, or null, e.g. { "process.env.APP_RELEASE": "1.2.3" }.',
			);
		}
		config.define = crust.define;
	}
	return config;
}

// Bun's rule for a define key: identifiers joined by dots. `bun build` fails on any other
// key, but the Bun that runs an entry for its Command Snapshot only reports it and goes on.
const DEFINE_KEY =
	/^[\p{ID_Start}$_][\p{ID_Continue}$]*(?:\.[\p{ID_Start}$_][\p{ID_Continue}$]*)*$/u;

/**
 * `option` (the `define` build option or `--define`) over package.json `crust.define`, per
 * key, with each constant serialized to the JSON literal Bun replaces its key with.
 */
function resolveDefine(
	option: BuildOptions["define"],
	config: CrustConfig,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries({ ...config.define, ...option }).map(([key, value]) => {
			const quoted = JSON.stringify(key);
			if (!DEFINE_KEY.test(key)) {
				throw new Error(
					`Invalid define key ${quoted}.\n  A key is the expression to replace: an identifier or a dotted path, such as process.env.APP_RELEASE.`,
				);
			}
			// A constant for `process` or `process.env` replaces every environment read, crust's
			// own included; the `Bun.build` driver's object literal takes `__proto__` as a prototype.
			if (key === "process" || key === "process.env" || key === "__proto__") {
				throw new Error(
					`define key ${quoted} is reserved.\n  Define a path below process.env, such as process.env.APP_RELEASE.`,
				);
			}
			// An object property named __proto__ is its prototype, so the variable could not be set.
			if (key === "process.env.__proto__") {
				throw new Error(
					`define key ${quoted} is reserved: crust build cannot set a variable named __proto__.`,
				);
			}
			if (
				key === "__CRUST_BUILT__" ||
				key === "__CRUST_ENTRY__" ||
				key.startsWith("process.env.CRUST_INTERNAL_")
			) {
				throw new Error(
					`define key ${quoted} is reserved: crust build sets __CRUST_BUILT__, __CRUST_ENTRY__ and process.env.CRUST_INTERNAL_* itself.`,
				);
			}
			// With the variable set, `--env=PUBLIC_*` wins in the bundles while the define wins
			// in the entry run, so the Command Snapshot and the bundle could disagree.
			if (key.startsWith("process.env.PUBLIC_")) {
				throw new Error(
					`define key ${quoted} names a PUBLIC_* variable, which bundles embed from the build environment and env files ahead of a define.\n  Set ${key.slice("process.env.".length)} for the build instead, or define a name without the PUBLIC_ prefix.`,
				);
			}
			if (!isDefineValue(value)) {
				throw new Error(
					`Invalid define value for ${quoted}: a constant is a string, finite number, boolean, or null.`,
				);
			}
			// A module Bun loads as built reads the variable, which holds only a string without null bytes.
			if (DEFINE_ENV_KEY.test(key)) {
				if (typeof value !== "string") {
					throw new Error(
						`Invalid define value for ${quoted}: a process.env constant is a string, as a variable is.`,
					);
				}
				if (value.includes("\0")) {
					throw new Error(
						`Invalid define value for ${quoted}: a process.env constant cannot contain a null byte.`,
					);
				}
			}
			return [key, JSON.stringify(value)];
		}),
	);
}

function hasDependency(pkg: JsonObject, name: string): boolean {
	return [pkg.dependencies, pkg.devDependencies].some((deps) => isJsonObject(deps) && name in deps);
}

const NON_DEPENDENCY_SECTIONS = [
	"devDependencies",
	"optionalDependencies",
	"peerDependencies",
] as const;

const isCrustPackage = (name: string) => name === "crustjs" || name.startsWith("@crustjs/");

const rejectCrustPackage = (quoted: string, detail: string): never => {
	throw new Error(
		`package.json crust.external cannot name ${quoted}${detail}.\n  Crust packages must stay bundled: core detects a packaged build through a define the bundler injects, and an external Crust package would load a second copy of core.`,
	);
};

/**
 * `crust.external` names ship as root `dependencies` of a Node or Bun runtime
 * package, so each needs a publishable `dependencies` range. Crust packages
 * stay bundled so all code sees the same Core and its bundler-defined `__CRUST_BUILT__` marker.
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
		if (isCrustPackage(name)) {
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
		const aliased = /^npm:(@?[^@]+)/i.exec(range)?.[1];
		if (aliased !== undefined && isCrustPackage(aliased)) {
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

	const outputDir = resolve(cwd, CRUST_DIR);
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
		// A successful build deletes the previous .crust/, and with it this entry or a link to it.
		if (resolvesThrough(entryPath, outputDir)) {
			throw new Error(
				`package.json bin ${JSON.stringify(command)} entry ${JSON.stringify(source)} is in or reached through the build output ${outputDir}, which crust build replaces.\n  Keep source entries outside ${CRUST_DIR}/.`,
			);
		}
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
	 * Canonical compiler targets or `["host"]` for just this machine. Overrides
	 * package.json `crust.targets`; omit both to build for the host.
	 * Rejected for runtime packages. Known names are completion hints only; any
	 * string is checked at build time.
	 */
	targets?: ReadonlyArray<"host" | BunTarget | NodeTarget | (string & {})> | undefined;
	/**
	 * Env files, resolved against `cwd`, that the entry runs with while its Command Snapshot
	 * is prepared and whose `PUBLIC_*` values are inlined into the output. `PUBLIC_*`
	 * variables of the build's own environment are inlined too and win over the files; one
	 * that is set nowhere stays a run-time read.
	 */
	envFiles?: ReadonlyArray<string> | undefined;
	/**
	 * Build-time constants: each key is an expression to replace, such as
	 * `process.env.APP_RELEASE`, and each value the constant that replaces it, both in the
	 * output and in the entry while its Command Snapshot is prepared. Merged over
	 * package.json `crust.define`, per key. `process.env.PUBLIC_*` and
	 * `process.env.CRUST_INTERNAL_*` keys, `__CRUST_BUILT__` and `__CRUST_ENTRY__` are rejected.
	 */
	define?: Readonly<Record<string, string | number | boolean | null>> | undefined;
	/** Minify the output. Default: true. */
	minify?: boolean | undefined;
	/**
	 * Compile host Bun binaries to machine code instead of bytecode (experimental, Bun 1.5+).
	 * Overrides package.json `crust.aot`. Default: false.
	 */
	aot?: boolean | undefined;
	/** Remove Bun CLI tools and, with AOT, unused APIs. Defaults on for Bun 1.5+ binaries (experimental). Overrides `crust.trim`. */
	trim?: BunTrim | undefined;
	/**
	 * Precompile Bun output to bytecode for faster startup. Default: true for non-AOT Bun binaries, false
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
	/** Constants as Bun `define` values: see {@link resolveDefine}. */
	define: Record<string, string>;
	bunPlugins: Array<string>;
	minify: boolean;
	bytecode: boolean;
	aot: boolean;
	trim: BunTrim | undefined;
	/** Run a Node package bundle with a V8 code cache (`crust.codeCache`). */
	codeCache: boolean;
};

/**
 * The publishable `.crust/` tree: a root-only runtime package, or a root
 * launcher package plus one platform package per binary target.
 */
type ReleaseLayout =
	| { runtime: "bun"; artifact: "binary"; targets: Array<BunTarget> }
	| { runtime: "node"; artifact: "binary"; targets: Array<NodeTarget> }
	| { runtime: BuildRuntime; artifact: "package" };

type BuildPlan = CommonBuildPlan & ReleaseLayout;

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

/** Resolve the project and output layout without inspecting the host compiler or build flags. */
export function planRelease(options: Pick<PlanOptions, "artifact" | "targets">, cwd: string) {
	const userPackageJson = readUserPackageJson(cwd);
	const config = readCrustConfig(userPackageJson);
	const { runtime, source: runtimeSource } = resolveBuildRuntime(userPackageJson, config);
	const artifact = resolveArtifact(options.artifact, config);
	const entries = resolveBinEntries(cwd, userPackageJson);
	validatePackageIdentity(userPackageJson, "package.json");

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
	const external = config.external ?? [];
	validateExternal(external, userPackageJson, config.artifact);

	let targetInputs = options.targets?.length ? options.targets : config.targets;
	// Only a build can select the current machine; a release must name fixed platforms.
	if (options.targets?.includes("host")) {
		if (options.targets.length !== 1) {
			throw new Error("Use --target host alone or list explicit compiler targets.");
		}
		targetInputs = undefined;
	}
	let layout: ReleaseLayout;
	if (artifact === "package") {
		layout = { runtime, artifact };
	} else if (runtime === "bun") {
		layout = { runtime, artifact, targets: resolveTargets(BUN_TARGETS, targetInputs) };
	} else {
		layout = { runtime, artifact, targets: resolveTargets(NODE_TARGETS, targetInputs) };
	}
	return {
		...layout,
		cwd,
		userPackageJson,
		config,
		runtimeSource,
		entries,
		stageDir: resolve(cwd, CRUST_DIR),
		include: config.include ?? [],
		external: artifact === "package" ? external : [],
	};
}

export function planBuild(options: PlanOptions, cwd: string): BuildPlan {
	const { config, ...release } = planRelease(options, cwd);
	const { runtime, artifact } = release;
	const envFiles = resolveEnvFilePaths(cwd, options.envFiles);
	const define = resolveDefine(options.define, config);
	const bunPlugins = config.bunPlugins ?? [];
	const aot = options.aot ?? config.aot ?? false;
	// Only the selected compiler can decide the default. An explicit request must not be ignored.
	const trim = options.trim ?? config.trim;
	if ((aot || trim) && (runtime !== "bun" || artifact !== "binary")) {
		throw new Error(
			"--aot and --trim are only supported for Bun binaries. Use --no-aot and --no-trim to override package.json.",
		);
	}
	if (aot && options.bytecode) {
		throw new Error("--aot and --bytecode cannot be combined. Choose machine code or bytecode.");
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
	if (
		aot &&
		release.artifact === "binary" &&
		(release.targets.length !== 1 || release.targets[0] !== hostTarget(BUN_TARGETS))
	) {
		throw new Error(
			"--aot only supports the host target. Use --target host on each runner or use --no-aot.",
		);
	}

	return {
		...release,
		envFiles,
		define,
		bunPlugins,
		outDir: join(release.stageDir, "artifacts"),
		validate: options.validate ?? true,
		minify: options.minify ?? true,
		aot,
		trim,
		bytecode: runtime === "bun" && !aot && (options.bytecode ?? artifact === "binary"),
		codeCache: runtime === "node" && artifact === "package" && (config.codeCache ?? true),
	};
}

type SelectedCompilers = {
	/** The compiler a binary embeds, as its step line names it; a runtime package embeds none. */
	compiler?: string;
	stage: (prepared: PreparedEntries | undefined) => Promise<Array<BuildArtifact>>;
};

/**
 * What a bundle's line says of its launcher, on or off and why, and the files the launcher runs
 * from beside `outfile` when it is on.
 */
const launcherOf = (
	name: string,
	off: string | undefined,
	outfile: string,
	suffixes: ReadonlyArray<string>,
): BundleOutput => ({
	said: off === undefined ? `${name} on` : `${name} off: ${off}`,
	beside:
		off === undefined ? suffixes.map((suffix) => `_${basename(outfile, ".js")}${suffix}`) : [],
});

/** A binary's compiler as its step line names it. */
const compilerName = (compiler: BuildCompiler) =>
	`${compiler.runtime} ${compiler.version} ${dim(`(${compiler.runner.command})`)}`;

/** The first line of what made a build step fail, without the `Build failed for <path>:` header it follows on the next line (the compiler's output) or on the same one. */
const failureLine = (error: unknown): string =>
	(error instanceof Error ? error.message : String(error))
		.replace(/^Build failed for [^\n]*?:(?:\n| )/, "")
		.split("\n")[0] ?? "";

/**
 * Bundles a runtime package entry to `outfile`. A Node bundle that can run as a script gets a code
 * cache launcher ({@link installCodeCacheLauncher}), and with `--bytecode` a Bun bundle that can
 * run in a function gets a bytecode launcher ({@link installBytecodeLauncher}); any other is built
 * as without it. Returns what the bundle's line says of the launcher and its files.
 */
async function buildPackageBundle(
	entry: string,
	outfile: string,
	plan: BuildPlan,
	runner: BuildRunner,
): Promise<BundleOutput | undefined> {
	const { runtime: target, bytecode } = plan;
	let codeCacheOff = !plan.codeCache ? "crust.codeCache is false" : undefined;
	let bytecodeOff: string | undefined;
	if (target === "node" && codeCacheOff === undefined) {
		try {
			await execScriptBuild(target, entry, outfile, plan, runner, true);
			codeCacheOff = await installCodeCacheLauncher(outfile, async (launcherEntry) => {
				await execScriptBuild(
					"node",
					launcherEntry,
					outfile,
					// Crust's own code: a project constant must not replace what the launcher reads.
					{ ...plan, bunPlugins: [], external: [], define: {} },
					runner,
				);
			});
		} catch (error) {
			// The build below reports the entry's own errors.
			codeCacheOff = `its code cache build failed (${failureLine(error)})`;
			rmSync(join(dirname(outfile), `_${basename(outfile)}`), { force: true });
		}
	}
	if (bytecode) {
		try {
			bytecodeOff = await installBytecodeLauncher(
				outfile,
				plan.minify,
				runner,
				(bundlePath) => execScriptBuild(target, entry, bundlePath, plan, runner, true),
				async (launcherEntry) => {
					await execScriptBuild(
						target,
						launcherEntry,
						outfile,
						{ ...plan, bunPlugins: [], external: [], define: {} },
						runner,
					);
				},
			);
		} catch (error) {
			// The build below reports the entry's own errors.
			bytecodeOff = `its bytecode build failed (${failureLine(error)})`;
		}
	}
	const launched =
		target === "node" ? codeCacheOff === undefined : bytecode && bytecodeOff === undefined;
	if (!launched) {
		await execScriptBuild(target, entry, outfile, plan, runner);
	}
	if (target === "node") {
		return launcherOf("code cache", codeCacheOff, outfile, [".js"]);
	}
	return bytecode
		? launcherOf("bytecode", bytecodeOff, outfile, [".bytecode.js", ".bytecode.js.jsc", ".esm.js"])
		: undefined;
}

// The Bun snapshot need not describe a Node or plugin-transformed bundle. Standalone
// executables can be copied without their sibling files or beside stale ones.
function entryDefines(plan: BuildPlan, command: string | undefined) {
	return {
		...plan.define,
		__CRUST_ENTRY__:
			plan.runtime === "bun" &&
			plan.artifact === "package" &&
			plan.bunPlugins.length === 0 &&
			command !== undefined
				? JSON.stringify(command)
				: "undefined",
	};
}

/**
 * Selects the binary compiler before staging. Binaries use
 * the selected compiler's own version (`resolveBinaryCompiler`, or
 * `resolveNodeBinaryCompiler` with tsdown's requirements for node, whose
 * targets' embedded Node binaries are also provisioned here); runtime
 * packages are bundled by Bun and embed no runtime, so engines stay a consumer
 * requirement there and are not checked against the bundler.
 */
async function selectCompilers(
	plan: BuildPlan,
	io: LineIO,
	runner: BuildRunner,
	measurements?: BuildMeasurements,
): Promise<SelectedCompilers> {
	const forEntry = (command?: string): BuildPlan => ({
		...plan,
		define: entryDefines(plan, command),
	});
	if (plan.artifact === "package") {
		return {
			stage: (prepared) =>
				runDistributeBuild(
					plan,
					{
						execute: async (entry, outfile) => {
							const output = await buildPackageBundle(
								entry,
								outfile,
								forEntry(prepared?.artifactOwners.get(entry)),
								runner,
							);
							// Only a successful cache/bytecode launcher has sidecar files.
							if (measurements && output?.beside?.length) {
								measurements.optimizedEntries = (measurements.optimizedEntries ?? 0) + 1;
							}
							return output;
						},
					},
					io,
					prepared?.reports,
				),
		};
	}

	if (plan.runtime === "node") {
		const compiler = await resolveNodeBinaryCompiler(plan.userPackageJson, plan.cwd);
		// Downloads and unpacks each target's Node now, so a missing tar/xz/unzip keeps the stage.
		const useCodeCache = await provisionNodeExeTargets(plan.targets, plan.cwd, compiler);
		if (measurements) {
			measurements.cachedTargets = plan.targets.filter(
				(target) => useCodeCache[target] === true,
			).length;
		}
		return {
			compiler: `${compilerName(compiler)}${dim(` · code cache ${formatCodeCache(useCodeCache)}`)}`,
			stage: async (prepared) => {
				// The Bun bundle does not depend on the target: build it once per command.
				const bundleDir = await mkdtemp(join(tmpdir(), "crust-node-bundle-"));
				const bundles = new Map<string, string>();
				const distribution: Distribution<NodeTarget> = {
					table: NODE_TARGETS,
					targets: plan.targets,
					embeddedRuntimeVersion: compiler.version,
					execute: async (entry, outfile, target) => {
						let bundle = bundles.get(entry);
						if (bundle === undefined) {
							bundle = join(bundleDir, `${bundles.size}.mjs`);
							await execScriptBuild("node", resolve(plan.cwd, entry), bundle, forEntry(), runner);
							bundles.set(entry, bundle);
						}
						await execNodeBinaryBuild(
							bundle,
							outfile,
							target,
							plan,
							compiler,
							io.stderr,
							useCodeCache[target] === true,
						);
					},
				};
				try {
					return await runDistributeBuild(plan, distribution, io, prepared?.reports);
				} finally {
					await rm(bundleDir, { recursive: true, force: true });
				}
			},
		};
	}
	const compiler: BuildCompiler = await resolveBinaryCompiler(
		plan.userPackageJson,
		plan.cwd,
		runner,
	);
	const supportsAotAndTrim = satisfies(compiler.version, ">=1.5.0");
	const trim = plan.trim ?? supportsAotAndTrim;
	if ((plan.aot || trim) && !supportsAotAndTrim) {
		throw new Error(
			`--aot and --trim require Bun >=1.5.0. Found Bun ${compiler.version} (${compiler.runner.command}). Put a newer bun first on PATH.`,
		);
	}
	let description = compilerName(compiler);
	if (plan.aot || plan.bytecode) {
		description += dim(plan.aot ? " · AOT" : " · bytecode");
	}
	if (trim) {
		description += dim(!plan.aot && trim === true ? " · trim (tools only)" : " · trim");
	}
	const settings = { ...forEntry(), trim };
	return {
		compiler: description,
		stage: (prepared) =>
			runDistributeBuild(
				plan,
				{
					table: BUN_TARGETS,
					targets: plan.targets,
					embeddedRuntimeVersion: compiler.version,
					execute: (entry, outfile, target) =>
						execBuild(entry, outfile, target, settings, compiler.runner, io.stderr),
				},
				io,
				prepared?.reports,
			),
	};
}

/** What preparing the entries leaves for staging and for the lines after it. */
type PreparedEntries = {
	reports: Record<string, BuildReport>;
	/** Only a bin whose hooks produced files needs entry tracking in the runtime. */
	artifactOwners: Map<string, string>;
	/** Commands and generated files for each entry, printed after staging. */
	trees: Array<Array<string>>;
};

/**
 * Prepares every entry's Command Snapshot and checks that its root command is
 * named after the bin key, then merges the Extension build hook output into
 * `plan.outDir`. Each entry's hooks write into their own temporary directory;
 * the merge fails on any path two entries both write.
 */
async function prepareEntries(
	plan: BuildPlan,
	io: LineIO,
	snapshotRunner: BuildRunner,
): Promise<PreparedEntries> {
	const owners = new Map<string, ArtifactOwner>();
	const prepared: PreparedEntries = {
		reports: {},
		artifactOwners: new Map(),
		trees: [],
	};
	for (const { command, entryPath } of plan.entries) {
		const entryOutDir = await mkdtemp(join(tmpdir(), "crust-artifacts-"));
		try {
			const started = performance.now();
			const {
				snapshot,
				build: report,
				sources,
			} = await buildEntrypoint(
				entryPath,
				entryOutDir,
				plan.envFiles,
				entryDefines(plan, command),
				io,
				plan.cwd,
				snapshotRunner,
			);
			if (snapshot.meta.name !== command) {
				throw new Error(
					`package.json bin ${JSON.stringify(command)} builds ${entryPath}, whose root command is named ${JSON.stringify(snapshot.meta.name)}.\n` +
						"  The installed command, help, man pages, and skills use the root command name, so defineCommand(name) must match the bin key; rename one of them.",
				);
			}
			io.stdout(stepLine("Snapshot", command, formatDuration(performance.now() - started)));
			mergeEntryArtifacts(entryOutDir, plan.outDir, command, owners);
			prepared.reports[command] = report;
			if (report.extensions.some(({ files }) => files.length > 0)) {
				prepared.artifactOwners.set(entryPath, command);
			}
			prepared.trees.push(
				commandTreeLines(snapshot, sources, plan.cwd),
				generatedLines(command, report),
			);
		} finally {
			rmSync(entryOutDir, { recursive: true, force: true });
		}
	}
	return prepared;
}

const lines = (text: string) => (text.trim() ? text.trimEnd().split(/\r?\n/) : []);

/**
 * Runs the TypeScript that `cwd` resolves (`tsc --noEmit`) on the project's root
 * `tsconfig.json`; throws with its output on errors. tsc would otherwise look for
 * a tsconfig.json in parent directories, so the root one is required.
 */
async function typecheckProject(
	cwd: string,
	runner: BuildRunner,
	io: LineIO,
	extra: ReadonlyArray<string>,
): Promise<string> {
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
	// bin/tsc is a JavaScript launcher (TypeScript 7's starts its native compiler).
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
	return `typescript${version} ${dim(`(tsc ${args.join(" ")})`)}`;
}

/**
 * Takes `.crust.lock` in the real project directory `project`, which `crust build` or `crust combine` holds while
 * it stages and replaces `.crust/`, and `crust publish` (not a dry run) while it reads and
 * uploads it. Returns the lock directory; throws when another process holds it.
 */
export function lockProject(project: string): string {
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
			`crust build, crust combine or crust publish is already using ${project}, or an interrupted command left its lock.\n` +
				`  Remove ${lockDir} only after confirming no build, combine or publish is running.${restore}`,
			{ cause: error },
		);
	}
	return lockDir;
}

/** Keep the previous stage until a complete replacement is ready, even across a failed rename. */
export async function withStage<T>(
	cwd: string,
	run: (staging: string, commit: () => void) => Promise<T>,
): Promise<T> {
	const lockDir = lockProject(realpathSync(cwd));
	// Set when the lock holds the only copy of the previous build.
	let keepLock = false;
	try {
		const staging = join(lockDir, "stage");
		const stageDir = join(cwd, CRUST_DIR);
		return await run(staging, () => {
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
		});
	} finally {
		if (!keepLock) {
			rmSync(lockDir, { recursive: true, force: true });
		}
	}
}

/**
 * Stages the publishable npm tree in `<cwd>/.crust` for one runtime/artifact
 * combination: a root package with one `bin/<command>.js` per package.json
 * `bin` entry, each the command's bundle (artifact `package`) or a Node
 * launcher (artifact `binary`), plus for binaries one platform package per
 * target holding one executable per command. Command names and source entries
 * come from `bin`; the runtime, artifact, Bun plugins, extra directories,
 * external dependencies, and `define` constants from package.json `crust`. The
 * project's own `tsc --noEmit` runs first unless `typecheck` is false. The type check,
 * bundling, and Command Snapshots use the first `bun` on PATH, even when called under Bun.
 * Node binaries also need a node on PATH that the project's tsdown can build executables with.
 *
 * Throws on any failure, leaving the previous `.crust/` stage untouched: the
 * tree is staged in `.crust.lock/stage` and replaces `.crust/` only once the
 * build succeeds. A build, combine or non-dry-run publish in the same real project
 * directory holds an exclusive lock across processes. If interrupted, remove
 * `.crust.lock` only when none of these operations is running, after moving
 * `.crust.lock/previous` back to `.crust/` if `.crust/` is missing.
 */
export function build(options: BuildOptions = {}): Promise<BuildResult> {
	return runBuild(options);
}

/** CLI-only observations. Never retain the plan, command names, or compiler output. */
export interface BuildMeasurements {
	mode?: {
		runtime: BuildRuntime;
		artifact: ArtifactKind;
		source: RuntimeSource;
		targets: ReadonlyArray<BunTarget | NodeTarget> | undefined;
		entryCount: number;
		typecheck: boolean;
		validate: boolean;
		bytecode: boolean;
		aot: boolean;
		codeCache: boolean;
	};
	optimizedEntries?: number;
	cachedTargets?: number;
}

export async function runBuild(
	options: BuildOptions,
	measurements?: BuildMeasurements,
): Promise<BuildResult> {
	const cwd = resolve(options.cwd ?? process.cwd());
	return withStage(cwd, async (staging, commit) => {
		const planned = planBuild(options, cwd);
		const typecheck = options.typecheck ?? true;
		if (measurements) {
			measurements.mode = {
				runtime: planned.runtime,
				artifact: planned.artifact,
				source: planned.runtimeSource,
				targets: planned.artifact === "binary" ? planned.targets : undefined,
				entryCount: planned.entries.length,
				typecheck,
				validate: planned.validate,
				bytecode: planned.bytecode,
				aot: planned.aot,
				codeCache: planned.codeCache,
			};
		}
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
		const startedAt = performance.now();
		const { name, version } = plan.userPackageJson;
		// Where the runtime came from, unless package.json sets it.
		const runtimeFrom = {
			"from package.json": "",
			"inferred from @types/node": " (runtime inferred from @types/node)",
			default: " (default runtime)",
		}[plan.runtimeSource];
		const facts = [
			`${plan.runtime} ${plan.artifact}${runtimeFrom}`,
			...(plan.artifact === "binary"
				? [`${plan.targets.length} ${plan.targets.length === 1 ? "target" : "targets"}`]
				: []),
		];
		io.stdout(
			`${bold("crust build")}  ${[name, version].filter((part) => typeof part === "string").join(" ")} ${dim(facts.map((fact) => `· ${fact}`).join(" "))}`,
		);
		io.stdout("");
		for (const { entryPath } of plan.entries) {
			// The build writes its own shebang; the entry's still decides what a linked command starts.
			const named = /^#![^\n]*\b(bun|node)\b/.exec(readFileSync(entryPath, "utf8"))?.[1];
			if (named !== undefined && named !== plan.runtime) {
				io.stderr(
					`${yellow("Warning:")} ${entryPath} starts with a ${named} shebang but crust.runtime is "${plan.runtime}". The build targets ${plan.runtime}; a linked command (npm link) still starts ${named}.`,
				);
			}
		}
		const runner = resolveBunBuildRunner();
		const tscArgs = options.tscArgs ?? [];
		if (typecheck) {
			const started = performance.now();
			const checked = await typecheckProject(cwd, runner, io, tscArgs);
			io.stdout(stepLine("Type check", checked, formatDuration(performance.now() - started)));
		} else if (tscArgs.length > 0) {
			throw new Error(
				`Arguments for tsc were given (${tscArgs.join(" ")}), but --no-typecheck skips the type check.\n  Drop --no-typecheck, or drop the arguments after --.`,
			);
		}
		const selecting = performance.now();
		const compilers = await selectCompilers(plan, io, runner, measurements);
		if (compilers.compiler !== undefined) {
			io.stdout(
				stepLine("Compiler", compilers.compiler, formatDuration(performance.now() - selecting)),
			);
		}
		// validate: false skips the snapshots (and so the name check and hooks), not the bin validation above.
		const prepared = plan.validate ? await prepareEntries(plan, io, runner) : undefined;
		const reports = prepared?.reports;
		const artifacts = await compilers.stage(prepared);
		commit();
		// Printed only once the new tree is .crust/, so a failed swap never follows a success line.
		const packageDirs = artifacts
			.filter(({ kind }) => kind === "package-json")
			.map(({ path }) => dirname(path));
		for (const tree of prepared?.trees ?? []) {
			if (tree.length > 0) {
				io.stdout("");
				for (const line of tree) {
					io.stdout(line);
				}
			}
		}
		io.stdout("");
		io.stdout(
			`${green("✓")} Staged ${packageDirs.length} ${packageDirs.length === 1 ? "package" : "packages"} in ${CRUST_DIR}/ ${dim(`(${packageDirs.map((dir) => basename(dir)).join(", ")}) · ${formatDuration(performance.now() - startedAt)}`)}`,
		);
		const result: BuildResult = {
			stageDir,
			artifacts: artifacts.map((artifact) => ({ ...artifact, path: staged(artifact.path) })),
		};
		if (reports) {
			result.reports = reports;
		}
		return result;
	});
}
