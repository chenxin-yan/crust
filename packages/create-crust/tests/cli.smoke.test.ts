/**
 * @module-tag windows
 * @module-tag macos
 * @module-tag network
 * @module-tag mise
 */
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { BuildOptions } from "@crustjs/crust";
import { isJsonObject } from "@crustjs/utils/json";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import { BUN_TARGETS, hostTarget, NODE_TARGETS } from "../../crust/src/targets.ts";
import { reapBoundedProcesses, runBoundedProcess } from "../../crust/tests/bounded-process.ts";
import { floorRuntime, seaNodeBinDir, workspaceClosure } from "../../crust/tests/helpers.ts";
import { which } from "../../utils/src/process.ts";
import type { RunProcessResult } from "../../utils/src/process.ts";
import { defined, jsonObject, jsonString, readJsonObject } from "./helpers.ts";

type Runtime = "bun" | "node";
type Artifact = NonNullable<BuildOptions["artifact"]>;

const builtCliPath = resolve(import.meta.dirname, "..", ".crust", "root", "bin", "create-crust.js");
const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
// A directory of this run's own: two runs on one machine would otherwise write over each other.
const smokeRoot = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), "create-crust-smoke-"));
const localPackageDir = join(smokeRoot, "local-packages");

// The scaffolded project's runtime dependencies, packed from their local builds.
const packedPackages = workspaceClosure([
	"@crustjs/core",
	"@crustjs/extensions",
	"@crustjs/testing",
]);
// Linked, not packed: the published layout is the staged `.crust/root`, while the workspace
// package's bin is its source, which the smoke runs with Bun by path.
const linkedCrustDir = join(repoRoot, "packages", "crust");

let localSpecs: Record<string, string> = {};
// Generated projects run on the oldest Node that core's engines allow, first on PATH.
let floorNodeDir = "";
// Every command is killed by this deadline, set below the running hook or case timeout.
let commandDeadline = 0;
// A failed case leaves the workspace behind for the CI failure artifact.
let keepSmokeRoot = false;

/** Windows: spawn `cmd /c npm …` so npm resolves (`.cmd` shims need a shell). */
function npmArgv(args: Array<string>): Array<string> {
	if (process.platform === "win32") {
		return ["cmd", "/c", "npm", ...args];
	}
	return ["npm", ...args];
}

function run(
	command: Array<string>,
	cwd: string,
	env?: Record<string, string>,
): Promise<RunProcessResult> {
	return runBoundedProcess(defined(command[0], "a command to run"), command.slice(1), {
		cwd,
		env: {
			...process.env,
			PATH: `${floorNodeDir}${delimiter}${process.env.PATH}`,
			...env,
		},
		timeout: Math.max(1, commandDeadline - Date.now()),
	});
}

function formatFailure(
	label: string,
	command: Array<string>,
	cwd: string,
	result: RunProcessResult,
): string {
	return [
		`${label} failed`,
		`command: ${command.join(" ")}`,
		`cwd: ${cwd}`,
		`exit code: ${result.exitCode}`,
		`stdout:\n${result.stdout.trim() || "<empty>"}`,
		`stderr:\n${result.stderr.trim() || "<empty>"}`,
	].join("\n\n");
}

function assertSuccess(
	label: string,
	command: Array<string>,
	cwd: string,
	result: RunProcessResult,
): void {
	if (result.exitCode !== 0) {
		throw new Error(formatFailure(label, command, cwd, result));
	}
}

/** The linked workspace crust's bin is its Bun source entry, so run it with Bun. */
function crustBuildArgv(projectDir: string, runtime: Runtime, artifact: Artifact): Array<string> {
	const crustCli = join(projectDir, "node_modules", "@crustjs", "crust", "src", "cli.ts");
	if (artifact === "package") {
		return [defined(which("bun"), "bun on PATH"), crustCli, "build"];
	}
	// The scaffold lists every target; this machine's alone avoids cross-compile
	// downloads (flaky on Windows CI for Linux Bun artifacts).
	const target = runtime === "bun" ? hostTarget(BUN_TARGETS) : hostTarget(NODE_TARGETS);
	if (!target) {
		throw new Error(`No ${runtime} target matches this machine.`);
	}
	return [defined(which("bun"), "bun on PATH"), crustCli, "build", "--target", target];
}

async function packLocalDependencyPackages(): Promise<Record<string, string>> {
	mkdirSync(localPackageDir, { recursive: true });
	const specs: Record<string, string> = {};
	specs["@crustjs/crust"] = `file:${linkedCrustDir.replaceAll("\\", "/")}`;

	for (const pkg of packedPackages) {
		const packageDir = pkg.dir;
		if (!existsSync(join(packageDir, "dist"))) {
			throw new Error(`${pkg.name} has no dist. Run the package build first.`);
		}

		const before = new Set(readdirSync(localPackageDir));
		const packCommand = [
			"pnpm",
			"pack",
			"--pack-destination",
			localPackageDir,
			"--dir",
			packageDir,
		];
		const pack = await run(packCommand, repoRoot);
		assertSuccess(`pack ${pkg.name}`, packCommand, repoRoot, pack);

		const tarballs = readdirSync(localPackageDir).filter(
			(entry) => entry.endsWith(".tgz") && !before.has(entry),
		);
		const [tarball] = tarballs;
		if (tarballs.length !== 1 || tarball === undefined) {
			throw new Error(`Expected one tarball for ${pkg.name}, found ${tarballs.length}.`);
		}
		specs[pkg.name] = pathToFileURL(join(localPackageDir, tarball)).href;
	}

	return specs;
}

function linkLocalDependencyPackages(projectDir: string, specs: Record<string, string>): void {
	const packageJsonPath = join(projectDir, "package.json");
	const packageJson = readJsonObject(packageJsonPath);

	packageJson.devDependencies ??= {};
	const devDependencies = jsonObject(packageJson, "devDependencies");
	const dependencies = isJsonObject(packageJson.dependencies)
		? packageJson.dependencies
		: undefined;
	for (const [name, spec] of Object.entries(specs)) {
		if (dependencies?.[name] !== undefined) {
			dependencies[name] = spec;
		} else {
			devDependencies[name] = spec;
		}
	}

	writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, "\t")}\n`);
}

/**
 * Adds a second `bin` entry to a scaffolded project: `src/admin.ts` is the
 * template's app with its root command renamed to `<name>-admin`, executed under
 * the entry's shebang, so the build has two commands with distinct names, entries,
 * and actions.
 */
function addSecondEntry(projectDir: string, name: string): string {
	const command = `${name}-admin`;
	const cli = readFileSync(join(projectDir, "src", "cli.ts"), "utf8");
	const app = readFileSync(join(projectDir, "src", "app.ts"), "utf8");
	writeFileSync(
		join(projectDir, "src", "admin.ts"),
		`${cli.slice(0, cli.indexOf("\n") + 1)}${app.replace(`new Crust(${JSON.stringify(name)}`, `new Crust(${JSON.stringify(command)}`)}\nawait app.execute();\n`,
	);
	const packageJsonPath = join(projectDir, "package.json");
	const packageJson = readJsonObject(packageJsonPath);
	jsonObject(packageJson, "bin")[command] = "src/admin.ts";
	writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, "\t")}\n`);
	return command;
}

/** A `node_modules/.bin` command the way a shell runs it: the `.cmd` shim through cmd.exe on Windows. */
function shimArgv(binDir: string, command: string, args: Array<string>): Array<string> {
	return process.platform === "win32"
		? ["cmd", "/c", join(binDir, `${command}.cmd`), ...args]
		: [join(binDir, command), ...args];
}

/**
 * `npm link`s `packageDir` into a fresh consumer (paths with spaces; npm prefix
 * and cache inside the smoke root, never the user's global state) and runs each
 * command's action and help through the shim npm generated. For the project
 * itself the shim runs the TypeScript source via its shebang; for `.crust/root`
 * it runs the staged launcher or bundle.
 */
async function linkAndRunCommands(
	label: string,
	packageDir: string,
	consumerDir: string,
	commands: ReadonlyArray<string>,
): Promise<void> {
	mkdirSync(consumerDir, { recursive: true });
	writeFileSync(
		join(consumerDir, "package.json"),
		'{ "name": "link-consumer", "private": true }\n',
	);
	const npmEnv = {
		npm_config_prefix: join(consumerDir, "npm prefix"),
		npm_config_cache: join(consumerDir, "npm cache"),
	};
	// --omit=optional: the staged root lists unpublished platform packages.
	const linkFlags = ["--ignore-scripts", "--offline", "--omit=optional", "--no-audit", "--no-fund"];
	const registerCommand = npmArgv(["link", ...linkFlags]);
	const register = await run(registerCommand, packageDir, npmEnv);
	assertSuccess(`${label} npm link (register)`, registerCommand, packageDir, register);
	const name = jsonString(readJsonObject(join(packageDir, "package.json")), "name");
	const linkCommand = npmArgv(["link", name, ...linkFlags]);
	const link = await run(linkCommand, consumerDir, npmEnv);
	assertSuccess(`${label} npm link ${name}`, linkCommand, consumerDir, link);
	// The shims below must reach this package (source tree or staged root), not a copy.
	expect(realpathSync(join(consumerDir, "node_modules", name))).toBe(realpathSync(packageDir));

	const binDir = join(consumerDir, "node_modules", ".bin");
	for (const command of commands) {
		const actionCommand = shimArgv(binDir, command, ["Ada"]);
		const action = await run(actionCommand, consumerDir);
		assertSuccess(`${label} ${command} action`, actionCommand, consumerDir, action);
		expect(action.stdout.trim()).toBe("Hello, Ada!");
		const helpCommand = shimArgv(binDir, command, ["--help"]);
		const help = await run(helpCommand, consumerDir);
		assertSuccess(`${label} ${command} --help`, helpCommand, consumerDir, help);
		expect(help.stdout).toContain(command);
	}
}

async function smokeRuntime(runtime: Runtime, artifact: Artifact): Promise<void> {
	const sampleDir = join(smokeRoot, `smoke-${runtime}-${artifact}`);
	const scaffoldCommand = [
		defined(which("bun"), "bun on PATH"),
		builtCliPath,
		sampleDir,
		"--runtime",
		runtime,
		"--artifact",
		artifact,
		"--no-install",
		"--no-git",
	];
	const scaffold = await run(scaffoldCommand, smokeRoot, {
		BUN_BE_BUN: "1",
		npm_config_user_agent: "npm/10.0.0 node/v22.0.0",
	});

	assertSuccess("create-crust scaffold", scaffoldCommand, smokeRoot, scaffold);
	expect(existsSync(join(sampleDir, "package.json"))).toBe(true);
	expect(existsSync(join(sampleDir, "tsconfig.json"))).toBe(true);
	expect(existsSync(join(sampleDir, "src", "cli.ts"))).toBe(true);
	expect(existsSync(join(sampleDir, "src", "app.test.ts"))).toBe(true);
	expect(existsSync(join(sampleDir, "README.md"))).toBe(true);

	const name = basename(sampleDir);
	const commands = [name, addSecondEntry(sampleDir, name)];
	linkLocalDependencyPackages(sampleDir, localSpecs);
	// Audit/funding lookups hit registry endpoints the smoke test does not need;
	// when they degrade, npm blocks on them and the test times out.
	const installCommand = npmArgv(["install", "--no-audit", "--no-fund"]);
	// A Node binary project installs and compiles with a Node the floor is too old for: it
	// lists tsdown, which needs >=26 to build executables and crashes the floor's npm (<11.6).
	const seaNodeDir = runtime === "node" && artifact === "binary" ? seaNodeBinDir() : null;
	const seaEnv = seaNodeDir
		? { PATH: `${seaNodeDir}${delimiter}${floorNodeDir}${delimiter}${process.env.PATH}` }
		: {};
	const install = await run(installCommand, sampleDir, {
		BUN_BE_BUN: "1",
		npm_config_user_agent: "npm/10.0.0 node/v22.0.0",
		...seaEnv,
	});
	assertSuccess("generated project install", installCommand, sampleDir, install);
	expect(existsSync(join(sampleDir, "node_modules"))).toBe(true);
	// The local utils tarball, not the unrelated registry 0.0.x shape (which has no
	// dist/ subpath files), must satisfy core's runtime dependency.
	const installedUtilsDir = join(sampleDir, "node_modules", "@crustjs", "utils");
	expect(readJsonObject(join(installedUtilsDir, "package.json")).version).toBe(
		readJsonObject(join(repoRoot, "packages", "utils", "package.json")).version,
	);
	expect(existsSync(join(installedUtilsDir, "dist", "terminal.js"))).toBe(true);
	expect(existsSync(join(sampleDir, "package-lock.json"))).toBe(true);

	// Run the template's own check:types script the way its users do.
	const checkTypesCommand = npmArgv(["run", "check:types"]);
	const checkTypes = await run(checkTypesCommand, sampleDir);
	assertSuccess("generated project type-check", checkTypesCommand, sampleDir, checkTypes);

	// Run the template's own test script the way its users do.
	const testCommand = npmArgv(["run", "test"]);
	const test = await run(testCommand, sampleDir);
	assertSuccess("generated project test", testCommand, sampleDir, test);

	const buildCommand = crustBuildArgv(sampleDir, runtime, artifact);

	// GitHub-hosted Windows: project is often on D: while default TEMP/cache are on C:;
	// Bun compile can fail extracting toolchains across volumes (oven-sh/bun#28327).
	const buildTmpDir = join(sampleDir, ".smoke-tmp");
	const buildBunCache = join(sampleDir, ".smoke-bun-cache");
	const buildEnv: Record<string, string> = {};
	if (process.platform === "win32") {
		mkdirSync(buildTmpDir, { recursive: true });
		mkdirSync(buildBunCache, { recursive: true });
		buildEnv.TEMP = buildTmpDir;
		buildEnv.TMP = buildTmpDir;
		buildEnv.BUN_INSTALL_CACHE_DIR = buildBunCache;
	}

	const build = await run(buildCommand, sampleDir, { ...buildEnv, ...seaEnv });
	assertSuccess("generated project build", buildCommand, sampleDir, build);
	expect(build.stdout).toContain("✓ Type check   typescript");

	const crustDir = join(sampleDir, ".crust");
	for (const command of commands) {
		expect(existsSync(join(crustDir, "root", "bin", `${command}.js`))).toBe(true);
	}
	const manifest = readJsonObject(join(crustDir, "manifest.json"));
	expect(manifest).toMatchObject({ runtime, artifact });
	expect(jsonObject(manifest, "root").bins).toEqual(commands);
	if (artifact === "binary") {
		// One `--target` stages exactly one platform package, holding every command's binary.
		expect(manifest.packages).toHaveLength(1);
		expect(Object.keys(jsonObject(manifest, "packages", 0, "bins"))).toEqual(commands);
		for (const command of commands) {
			expect(
				existsSync(
					join(
						crustDir,
						jsonString(manifest, "packages", 0, "dir"),
						jsonString(manifest, "packages", 0, "bins", command),
					),
				),
			).toBe(true);
		}
	} else {
		expect(manifest.packages).toEqual([]);
		expect(manifest).not.toHaveProperty("embeddedRuntimeVersion");
	}

	// Run the template's own `start` script the way its users do, so the
	// launcher is exercised under the template's runtime (bun/node) and the
	// script's project-name path is verified. `--silent` drops npm's script banner,
	// which would otherwise satisfy the `name` assertion by itself.
	const startCommand = npmArgv(["run", "--silent", "start", "--", "--help"]);
	const start = await run(startCommand, sampleDir);
	assertSuccess("generated project start", startCommand, sampleDir, start);
	expect(start.stdout).toContain(name);

	// `bin` points at the source, so linking the project runs src/*.ts through the
	// runtime shebang (a cmd-shim `.cmd` on Windows); linking `.crust/root` runs
	// the staged launcher/bundle. Both consumers live under a path with spaces.
	const linkRoot = join(smokeRoot, "link consumers", `${runtime}-${artifact}`);
	await linkAndRunCommands("source link", sampleDir, join(linkRoot, "source"), commands);
	await linkAndRunCommands(
		"staged link",
		join(crustDir, "root"),
		join(linkRoot, "staged"),
		commands,
	);
}

function smokeCase(runtime: Runtime, artifact: Artifact): () => Promise<void> {
	return async () => {
		// Leaves headroom before the 300s case timeout to fail with the command's output.
		commandDeadline = Date.now() + 280_000;
		try {
			await smokeRuntime(runtime, artifact);
		} catch (error) {
			keepSmokeRoot = true;
			throw error;
		}
	};
}

afterEach(reapBoundedProcesses);

afterAll(async () => {
	await reapBoundedProcesses();
	if (!keepSmokeRoot) {
		// Windows can briefly retain a lock on a just-exited executable.
		rmSync(smokeRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
	}
});

describe("create-crust smoke test", () => {
	// The hook's timeout covers mise downloading the floor Node on first use.
	beforeAll(async () => {
		floorNodeDir = dirname(floorRuntime("node"));

		if (!existsSync(builtCliPath)) {
			throw new Error(
				`Built CLI not found at ${builtCliPath}. Stage the CLI before tests (e.g. pnpm run stage in this package or pnpm run test).`,
			);
		}

		commandDeadline = Date.now() + 9000;
		localSpecs = await packLocalDependencyPackages();
	}, 300_000);

	// Generous timeouts: each case installs from the registry and compiles a
	// binary.
	for (const runtime of ["bun", "node"] as const) {
		for (const artifact of ["package", "binary"] as const) {
			// oxlint-disable-next-line vitest/expect-expect -- `smokeCase` returns the asserting test body.
			it(
				`${runtime} ${artifact}: scaffolds, installs, type-checks, builds, and runs`,
				smokeCase(runtime, artifact),
				300_000,
			);
		}
	}
});
