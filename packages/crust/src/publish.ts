import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { bold, cyan, dim, green } from "@crustjs/style";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { isWithin } from "@crustjs/utils/path";
import { runProcess, which } from "@crustjs/utils/process";
import type { RunProcessOptions, RunProcessResult } from "@crustjs/utils/process";

import type { ArtifactKind } from "./artifact-kinds.ts";
import { readCrustConfig } from "./build.ts";
import { validatePackageIdentity } from "./distribute.ts";
import type { LineIO } from "./distribute.ts";
import { binaryFilename } from "./launcher.ts";
import { BUN_TARGETS, NODE_TARGETS, resolveTargets } from "./targets.ts";
import type { TargetTable } from "./targets.ts";

/** Only the persisted fields publishing consumes; build reports remain informational. */
type PublishManifest = {
	version: string;
	embeddedRuntimeVersion?: string;
	runtime: "bun" | "node";
	artifact: ArtifactKind;
	root: {
		name: string;
		dir: string;
		bins: Array<string>;
		/** Runtime packages only: the files in `bin/` its launchers run from. */
		beside?: Array<string>;
	};
	packages: Array<{
		/** Platform alias, such as `linux-x64`. */
		target: string;
		name: string;
		dir: string;
		os: string;
		cpu: string;
		libc?: string;
		bins: Record<string, string>;
	}>;
	publishOrder: Array<string>;
};

function isNonemptyString(value: JsonValue | undefined): value is string {
	return typeof value === "string" && value.trim() !== "";
}

function isNonemptyStringArray(value: JsonValue | undefined): value is Array<string> {
	return Array.isArray(value) && value.every(isNonemptyString);
}

function isStringRecord(value: JsonValue | undefined): value is Record<string, string> {
	return isJsonObject(value) && Object.values(value).every(isNonemptyString);
}

/** publishConfig keys that decide which registry npm publishes to; see viewRegistryArgs. */
function isRegistryKey(key: string): boolean {
	return (
		key === "registry" || key === "scope" || (key.startsWith("@") && key.endsWith(":registry"))
	);
}

/** Only registry keys are interpreted; access, provenance, tag, ... pass through to npm. */
function isPublishConfig(value: JsonValue | undefined): value is JsonObject {
	return (
		isJsonObject(value) &&
		Object.entries(value).every(([key, entry]) => !isRegistryKey(key) || isNonemptyString(entry))
	);
}

function assertPublishManifest(value: JsonValue): asserts value is PublishManifest {
	if (
		!isJsonObject(value) ||
		!isNonemptyString(value.version) ||
		(value.embeddedRuntimeVersion !== undefined &&
			!isNonemptyString(value.embeddedRuntimeVersion)) ||
		(value.runtime !== "bun" && value.runtime !== "node") ||
		(value.artifact !== "package" && value.artifact !== "binary") ||
		!isJsonObject(value.root) ||
		!isNonemptyString(value.root.name) ||
		!isNonemptyString(value.root.dir) ||
		!isNonemptyStringArray(value.root.bins) ||
		// Even when empty, so an older stage is rebuilt rather than published unchecked.
		(value.artifact === "package") !== isNonemptyStringArray(value.root.beside) ||
		!isNonemptyStringArray(value.publishOrder) ||
		!Array.isArray(value.packages) ||
		// A binary build stages platform packages, a runtime package none.
		(value.artifact === "package") !== (value.packages.length === 0) ||
		// Array.from, so a hole is checked as a missing package rather than skipped.
		!Array.from(value.packages).every(
			(pkg: JsonValue) =>
				isJsonObject(pkg) &&
				isNonemptyString(pkg.target) &&
				isNonemptyString(pkg.name) &&
				isNonemptyString(pkg.dir) &&
				isNonemptyString(pkg.os) &&
				isNonemptyString(pkg.cpu) &&
				(pkg.libc === undefined || isNonemptyString(pkg.libc)) &&
				isStringRecord(pkg.bins),
		)
	) {
		throw new Error(
			"Invalid manifest.json: expected string identity and directory fields, root.bins and publishOrder arrays, root.beside exactly for a runtime package, package os/cpu/bins metadata, and platform packages exactly for a binary artifact. Run `crust build` again.",
		);
	}
}

type PublishPackageJson = {
	name: string;
	version: string;
	bin?: Record<string, string>;
	os?: Array<string>;
	cpu?: Array<string>;
	libc?: Array<string>;
	optionalDependencies?: Record<string, string>;
	publishConfig?: JsonObject;
};

/** One validated staged package in publish order. */
type StagedPackage = {
	dir: string;
	path: string;
	packageJson: PublishPackageJson;
};

type RunNpm = (
	dir: string,
	args: Array<string>,
	options?: Pick<RunProcessOptions, "stdio">,
) => Promise<RunProcessResult>;

type PublishOptions = {
	stageDir: string;
	tag?: string | undefined;
	registry?: string | undefined;
	dryRun?: boolean;
	/** Runs npm with `args` in `dir`; used for both `npm view` and `npm publish`. */
	runNpm?: RunNpm;
};

/** A JSON file `crust build` staged; corrupt contents mean the stage must be rebuilt. */
function readStagedJson(path: string): JsonValue {
	const text = readFileSync(path, "utf8");
	try {
		return parseJsonText(text);
	} catch (error) {
		throw new Error(
			`Invalid JSON in ${path}: ${error instanceof Error ? error.message : String(error)}\n  Run \`crust build\` again.`,
			{ cause: error },
		);
	}
}

export function readPublishManifest(stageDir: string): PublishManifest & { build?: JsonValue } {
	const manifestPath = join(stageDir, "manifest.json");
	if (!existsSync(manifestPath)) {
		throw new Error(
			`Staged manifest not found at ${manifestPath}\n  Run \`crust build\` before \`crust publish\`.`,
		);
	}

	const manifest = readStagedJson(manifestPath);
	assertPublishManifest(manifest);
	return manifest;
}

/**
 * Rejects a stage built before the project's name, version, or package.json
 * `crust.artifact` changed, which would publish the old release, and binaries
 * that are not a release: a binary release ships exactly the targets in
 * package.json `crust.targets`, which it requires, while `crust build` stages
 * only this machine's target without it and `--target` stages the ones it names.
 */
export function assertStageMatchesProject(projectDir: string, manifest: PublishManifest): void {
	const packageJsonPath = join(projectDir, "package.json");
	let project: JsonObject;
	try {
		const parsed = parseJsonText(readFileSync(packageJsonPath, "utf8"));
		project = isJsonObject(parsed) ? parsed : {};
	} catch (error) {
		throw new Error(
			`Could not read ${packageJsonPath} to check the staged packages against it: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
	const { name, version } = project;
	if (name !== manifest.root.name || version !== manifest.version) {
		throw new Error(
			`Stage is stale: .crust/ holds ${manifest.root.name}@${manifest.version}, but package.json is ${jsonText(name)}@${jsonText(version)}.\n  Run \`crust build\` before \`crust publish\`.`,
		);
	}
	const config = readCrustConfig(project);
	// Staged with `--artifact`, or before crust.artifact changed.
	if (config.artifact !== undefined && config.artifact !== manifest.artifact) {
		throw new Error(
			`Stage is stale: .crust/ holds a ${manifest.artifact} build, but package.json crust.artifact is "${config.artifact}".\n  Run \`crust build\`, which stages the artifact in crust.artifact.`,
		);
	}
	if (manifest.artifact === "package") {
		return;
	}
	const configured = config.targets;
	const staged = new Set(manifest.packages.map((pkg) => pkg.target));
	if (manifest.runtime === "node") {
		assertStagedTargets(NODE_TARGETS, configured, staged);
	} else {
		assertStagedTargets(BUN_TARGETS, configured, staged, config.aot);
	}
}

/** `staged` holds the staged platform aliases; `configured` is package.json `crust.targets`. */
function assertStagedTargets<T extends string>(
	table: TargetTable<T>,
	configured: ReadonlyArray<string> | undefined,
	staged: ReadonlySet<string>,
	aot = false,
): void {
	const rebuild = aot
		? "Run `crust build --target host` on each target host, then assemble the stages with `crust combine <stages...>`."
		: "Run `crust build` to stage exactly the targets in crust.targets.";
	if (!configured) {
		throw new Error(
			`A binary release ships the targets in package.json crust.targets, which is missing.\n` +
				`  List your release targets in package.json crust.targets. Valid ${table.runtime} targets: ${table.targets.join(", ")}\n  ${rebuild}`,
		);
	}
	const listed = resolveTargets(table, configured);
	const missing = listed.filter((target) => !staged.has(table.info[target].alias));
	if (missing.length > 0) {
		throw new Error(
			`Stage is incomplete: .crust/ holds ${[...staged].join(", ")}, but package.json crust.targets also lists ${missing.join(", ")}.\n  ${rebuild}`,
		);
	}
	// Staged with --target, or before the target left crust.targets.
	const aliases = new Set(listed.map((target) => table.info[target].alias));
	const unlisted = [...staged].filter((alias) => !aliases.has(alias));
	if (unlisted.length > 0) {
		throw new Error(
			`Stage is stale: .crust/ holds ${unlisted.join(", ")}, which package.json crust.targets does not list.\n  ${rebuild}`,
		);
	}
}

function readStagedPackageJson(stageDir: string, dir: string): PublishPackageJson {
	const packageJsonPath = join(stageDir, dir, "package.json");
	if (!existsSync(packageJsonPath)) {
		throw new Error(`Missing staged package.json: ${packageJsonPath}`);
	}

	if (!isWithin(stageDir, realpathSync(packageJsonPath))) {
		throw new Error(
			`Staged package.json resolves outside the staging directory: ${packageJsonPath}`,
		);
	}
	const value = readStagedJson(packageJsonPath);
	validatePackageIdentity(value, packageJsonPath);
	if (
		(value.bin !== undefined && !isStringRecord(value.bin)) ||
		(value.optionalDependencies !== undefined && !isStringRecord(value.optionalDependencies)) ||
		(value.publishConfig !== undefined && !isPublishConfig(value.publishConfig)) ||
		[value.os, value.cpu, value.libc].some(
			(field) => field !== undefined && !isNonemptyStringArray(field),
		)
	) {
		throw new Error(
			`Invalid staged package metadata in ${packageJsonPath}: expected string bin/dependency maps, os/cpu/libc arrays, and string publishConfig registry values.`,
		);
	}
	return value;
}

/**
 * A command's file, `bin/<name>` in the canonical `packagePath`, must be a regular file in a
 * real `bin/` directory: npm packs a linked file as a link and nothing behind a linked `bin/`.
 */
function assertPayload(packagePath: string, dir: string, file: string): void {
	const path = join(packagePath, file);
	if (
		lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true ||
		!lstatSync(dirname(path)).isDirectory()
	) {
		throw new Error(
			`Staged package ${dir} is missing ${file}, a regular file inside the package.\n  Run \`crust build\` again.`,
		);
	}
}

function assertUniqueDirs(dirs: Array<string>): void {
	const seen = new Set<string>();

	for (const dir of dirs) {
		if (seen.has(dir)) {
			throw new Error(`manifest.json contains duplicate staged directories: ${dir}`);
		}
		seen.add(dir);
	}
}

export function validatePublishManifest(
	stageDir: string,
	manifest: PublishManifest,
): Array<StagedPackage> {
	assertPublishManifest(manifest);
	// Resolve the explicitly selected root once; descendant links may not escape it.
	stageDir = realpathSync(stageDir);
	const listed = manifest.packages.map((pkg) => ({ pkg, dir: pkg.dir }));
	const listedDirs = listed.map(({ dir }) => dir);
	assertUniqueDirs([...listedDirs, manifest.root.dir]);
	assertUniqueDirs(manifest.publishOrder);

	if (manifest.publishOrder.at(-1) !== manifest.root.dir) {
		throw new Error("manifest.json must publish the root package last.");
	}

	const expectedPublishOrder = [...listedDirs, manifest.root.dir];
	if (manifest.publishOrder.length !== expectedPublishOrder.length) {
		throw new Error("manifest.json publishOrder does not match the staged packages.");
	}

	/** A staged directory's canonical path, and its position in `publishOrder`. */
	const place = (dir: string) => {
		const position = manifest.publishOrder.indexOf(dir);
		if (position === -1) {
			throw new Error(`manifest.json publishOrder is missing ${dir}.`);
		}
		const path = resolve(stageDir, dir);
		if (isAbsolute(dir) || path === stageDir || !isWithin(stageDir, path)) {
			throw new Error(`Staged package directory must be inside ${stageDir}: ${dir}`);
		}
		if (!existsSync(path)) {
			throw new Error(`Missing staged package directory: ${path}`);
		}
		const canonical = realpathSync(path);
		if (canonical === stageDir || !isWithin(stageDir, canonical)) {
			throw new Error(`Staged package directory resolves outside ${stageDir}: ${dir}`);
		}
		if (!statSync(canonical).isDirectory()) {
			throw new Error(`Staged package path is not a directory: ${dir}`);
		}
		return { path: canonical, position };
	};
	// In `expectedPublishOrder`'s order: the packages as listed, then the root.
	const packagePlaces = listed.map(({ pkg, dir }) => ({ pkg, dir, ...place(dir) }));
	const rootPlace = place(manifest.root.dir);
	assertUniqueDirs([...packagePlaces.map(({ path }) => path), rootPlace.path]);

	const rootPackageJson = readStagedPackageJson(stageDir, manifest.root.dir);
	if (rootPackageJson.name !== manifest.root.name) {
		throw new Error("Root staged package name does not match manifest.json.");
	}

	if (rootPackageJson.version !== manifest.version) {
		throw new Error("Root staged package version does not match manifest.json.");
	}

	const commands = manifest.root.bins;
	if (commands.length === 0) {
		throw new Error("manifest.json root.bins must list at least one command.");
	}
	if (new Set(commands).size !== commands.length) {
		throw new Error("manifest.json root.bins must contain unique command names.");
	}
	for (const command of commands) {
		if (rootPackageJson.bin?.[command] !== `bin/${command}.js`) {
			throw new Error(`Root staged package is missing correct bin metadata for ${command}.`);
		}
		assertPayload(rootPlace.path, manifest.root.dir, `bin/${command}.js`);
	}
	// A runtime package launcher runs its bundle from these, so the launcher alone runs nothing.
	for (const file of manifest.root.beside ?? []) {
		if (basename(file) !== file || file === "..") {
			throw new Error(`manifest.json root.beside must name files in bin/: ${file}.`);
		}
		assertPayload(rootPlace.path, manifest.root.dir, `bin/${file}`);
	}

	if (Object.keys(rootPackageJson.bin ?? {}).length !== commands.length) {
		throw new Error("Root staged package commands do not match manifest.json root.bins.");
	}

	const optionalDeps = rootPackageJson.optionalDependencies ?? {};
	const names = new Set([rootPackageJson.name]);
	// Each record at its position in publishOrder, which holds every staged directory once.
	const ordered: Array<StagedPackage> = [];
	ordered[rootPlace.position] = {
		dir: manifest.root.dir,
		path: rootPlace.path,
		packageJson: rootPackageJson,
	};

	for (const { pkg, dir, path, position } of packagePlaces) {
		if (names.has(pkg.name)) {
			throw new Error(`manifest.json contains duplicate package names: ${pkg.name}`);
		}
		names.add(pkg.name);
		const stagedPackageJson = readStagedPackageJson(stageDir, dir);
		ordered[position] = { dir, path, packageJson: stagedPackageJson };

		if (stagedPackageJson.name !== pkg.name) {
			throw new Error(`Staged package name mismatch for ${pkg.dir}.`);
		}

		if (stagedPackageJson.version !== rootPackageJson.version) {
			throw new Error("All staged package versions must match.");
		}

		if (stagedPackageJson.os?.[0] !== pkg.os) {
			throw new Error(`Staged package ${pkg.dir} is missing correct os metadata.`);
		}

		if (stagedPackageJson.cpu?.[0] !== pkg.cpu) {
			throw new Error(`Staged package ${pkg.dir} is missing correct cpu metadata.`);
		}

		// glibc and musl packages share os/cpu; a wrong or missing libc makes npm pick an unrunnable binary.
		if (
			pkg.libc ? stagedPackageJson.libc?.[0] !== pkg.libc : stagedPackageJson.libc !== undefined
		) {
			throw new Error(`Staged package ${pkg.dir} is missing correct libc metadata.`);
		}

		const table: TargetTable<string> = manifest.runtime === "node" ? NODE_TARGETS : BUN_TARGETS;
		const target = table.targets.find((name) => table.info[name]?.alias === pkg.target);
		const os = target === undefined ? undefined : table.info[target]?.os;
		if (target === undefined || os === undefined) {
			throw new Error(
				`Staged package ${pkg.dir} has an unknown ${table.runtime} target: ${pkg.target}.`,
			);
		}
		for (const command of commands) {
			// The file the launcher starts, not merely some file.
			const file = `bin/${binaryFilename(command, { target, os })}`;
			if (pkg.bins[command] !== file) {
				throw new Error(
					`Staged package ${pkg.dir} is missing correct bin metadata for ${command}.`,
				);
			}
		}

		if (Object.keys(pkg.bins).length !== commands.length) {
			throw new Error(`Staged package ${pkg.dir} commands do not match manifest.json root.bins.`);
		}
		for (const file of Object.values(pkg.bins)) {
			assertPayload(path, pkg.dir, file);
		}

		// A `bin` of the root's name in an optional package npm skips makes npm 10 drop the command.
		if (stagedPackageJson.bin !== undefined) {
			throw new Error(
				`Staged package ${pkg.dir} must not declare bin: the root package provides the commands.`,
			);
		}

		if (optionalDeps[pkg.name] !== rootPackageJson.version) {
			throw new Error(
				`Root package optionalDependencies must include ${pkg.name}@${rootPackageJson.version}.`,
			);
		}
	}
	return ordered;
}

// npm, not `bun publish`: only npm supports trusted publishing (OIDC) from CI
// (oven-sh/bun#15601). Staged package.json files carry no workspace: ranges,
// so npm can publish the directories directly. npm reads publishConfig.access
// from each staged package.json, copied from the project package.json.
function buildPublishCommand(args: {
	tag?: string | undefined;
	registry?: string | undefined;
}): Array<string> {
	const command = ["npm", "publish"];

	if (args.tag) {
		command.push("--tag", args.tag);
	}

	if (args.registry) {
		command.push("--registry", args.registry);
	}

	return command;
}

function defaultRunNpm(): RunNpm {
	const npm = which("npm");
	if (!npm) {
		throw new Error("npm was not found on PATH; it is required to publish.");
	}
	return (dir, args, options) => runProcess(npm, args, { cwd: dir, ...options });
}

function printProcessOutput({ stdout, stderr }: RunProcessResult, io: LineIO): void {
	if (stdout) {
		io.stdout(stdout.replace(/\r?\n$/, ""));
	}
	if (stderr) {
		io.stderr(stderr.replace(/\r?\n$/, ""));
	}
}

// `npm view` reads only flat CLI/npmrc options, while `npm publish` (npm 11)
// overlays the package's publishConfig onto them, dropping keys also given as
// CLI flags (npm/lib/commands/publish.js #getManifest); npm-registry-fetch's
// pickRegistry then picks `<@scope>:registry` for the package scope, else for
// the configured `scope`, else `registry`. Replay the overlay as CLI flags and
// let npm apply that precedence itself, so the lookup hits the registry the
// upload would — including when .npmrc carries its own `<@scope>:registry`,
// which only a scoped flag can beat.
function viewRegistryArgs(
	publishConfig: JsonObject | undefined,
	cliRegistry: string | undefined,
): Array<string> {
	const args = Object.entries(publishConfig ?? {}).flatMap(([key, value]) =>
		isRegistryKey(key) && !(key === "registry" && cliRegistry)
			? [`--${key}=${jsonText(value)}`]
			: [],
	);
	if (cliRegistry) {
		args.push("--registry", cliRegistry);
	}
	return args;
}

/**
 * A JSON field as text: a string as itself, an object or array as its JSON, and any other
 * value through `String()`, so a number `JSON.parse` overflowed to `Infinity` reads as one.
 */
function jsonText(value: JsonValue | undefined): string {
	if (typeof value === "string") {
		return value;
	}
	return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
}

function parseJson(text: string): JsonValue | undefined {
	try {
		return parseJsonText(text.trim());
	} catch {
		return undefined;
	}
}

/** Interprets `npm view <name>@<version> version --json`; anything but a clear yes/no aborts. */
function isVersionPublished(result: RunProcessResult, spec: string, version: string): boolean {
	const body = parseJson(result.stdout);
	// npm publishes ` v1.2.3+build` as `1.2.3` (libnpmpublish semver.clean: trim, drop a
	// leading `v`/`=`, drop build metadata) and view reports that normalized version.
	const published = version
		.trim()
		.replace(/^[=v]+/, "")
		.replace(/\+.*$/, "");
	if (result.exitCode === 0 && body === published) {
		return true;
	}
	const error = isJsonObject(body) && isJsonObject(body.error) ? body.error : undefined;
	if (result.exitCode !== 0 && error?.code === "E404") {
		return false;
	}
	const summary = error
		? `${jsonText(error.code)}: ${jsonText(error.summary ?? "")}`.trim()
		: result.stderr.trim() || result.stdout.trim() || "unrecognized npm view output";
	throw new Error(
		`Could not check whether ${spec} is already published (npm view exited ${result.exitCode ?? 1}): ${summary}\n  Nothing was published.`,
	);
}

/**
 * Whether `npm config get dry-run` printed a setting npm reads as on: as nopt's Boolean type does,
 * a number is on unless zero, and a word is on unless it is "false", "null" or "undefined".
 */
function isNpmDryRun(printed: string): boolean {
	const value = printed.trim();
	const number = Number(value);
	return Number.isNaN(number) ? !["false", "null", "undefined"].includes(value) : number !== 0;
}

function listDirs(dirs: Array<string>): string {
	return dirs.length > 0 ? dirs.join(", ") : "none";
}

export async function publishStagedPackages(
	manifest: PublishManifest,
	options: PublishOptions,
	io: LineIO,
): Promise<void> {
	const staged = validatePublishManifest(options.stageDir, manifest);

	// Windows records no execute permission, and a platform package has no `bin` for npm to make
	// executable at install. The launcher adds the permission on first run, which a user who does
	// not own the installed file (`sudo npm install -g`) cannot do.
	const unix = manifest.packages.filter((pkg) => pkg.os !== "win32").map((pkg) => pkg.dir);
	if (process.platform === "win32" && unix.length > 0) {
		io.stderr(
			`Warning: published from Windows, these binaries carry no execute permission: ${unix.join(", ")}. A user who does not own the installed files cannot start them; publish these targets from Linux or macOS.`,
		);
	}

	const command = buildPublishCommand({ tag: options.tag, registry: options.registry });
	io.stdout(`${dim("Publish order:")} ${manifest.publishOrder.join(" -> ")}`);
	for (const relativeDir of manifest.publishOrder) {
		io.stdout(`  ${cyan("→")} ${relativeDir}: ${dim(command.join(" "))}`);
	}

	if (options.dryRun) {
		io.stdout(dim("Versions already on the registry are detected and skipped at publish time."));
		return;
	}

	const runNpm = options.runNpm ?? defaultRunNpm();
	const version = manifest.version;

	io.stdout(`\n${dim(`Checking ${version} on the registry:`)}`);
	const missing: Array<StagedPackage> = [];
	const skipped: Array<string> = [];
	for (const pkg of staged) {
		const spec = `${pkg.packageJson.name}@${version}`;
		const args = ["view", spec, "version", "--json"];
		args.push(...viewRegistryArgs(pkg.packageJson.publishConfig, options.registry));
		let result: RunProcessResult;
		try {
			result = await runNpm(pkg.path, args);
		} catch (error) {
			throw new Error(
				`Could not check whether ${spec} is already published (npm view did not run: ${error instanceof Error ? error.message : String(error)})\n  Nothing was published.`,
				{ cause: error },
			);
		}
		let published: boolean;
		try {
			published = isVersionPublished(result, spec, version);
		} catch (error) {
			printProcessOutput(result, io);
			throw error;
		}
		if (published) {
			skipped.push(pkg.dir);
			io.stdout(`  ${cyan("→")} ${pkg.dir}: ${dim(`skip: ${version} already published`)}`);
		} else {
			missing.push(pkg);
			io.stdout(`  ${cyan("→")} ${pkg.dir}: publish`);
		}
	}

	if (missing.length === 0) {
		io.stdout(
			`\n${green("✓")} All ${bold(String(staged.length))} staged package(s) are already published as ${version}.`,
		);
		return;
	}

	// Under npm's own dry-run setting (npm_config_dry_run, or dry-run in an .npmrc) npm publish
	// uploads nothing and exits 0. Each upload runs in its own directory, whose .npmrc npm reads
	// for that upload alone, so read the setting in each that has one before the first upload; the
	// others share every other setting, so one of them answers for all.
	let sharedSettingRead = false;
	for (const pkg of missing) {
		if (!existsSync(join(pkg.path, ".npmrc"))) {
			if (sharedSettingRead) {
				continue;
			}
			sharedSettingRead = true;
		}
		const setting = await runNpm(pkg.path, ["config", "get", "dry-run"]);
		if (setting.exitCode !== 0) {
			throw new Error(
				`Could not read npm's dry-run setting for ${pkg.dir} (npm config get exited ${setting.exitCode ?? 1}): ${setting.stderr.trim() || setting.stdout.trim()}\n  Nothing was published.`,
			);
		}
		if (isNpmDryRun(setting.stdout)) {
			throw new Error(
				`npm's dry-run setting is ${setting.stdout.trim()} for ${pkg.dir}, so npm publish would upload nothing.\n  Unset npm_config_dry_run, or dry-run in an .npmrc, to publish, or run \`crust publish --dry-run\` to preview.\n  Nothing was published.`,
			);
		}
	}

	const published: Array<string> = [];
	for (const [index, pkg] of missing.entries()) {
		io.stdout(`\nPublishing ${bold(pkg.dir)} from ${dim(pkg.path)}...`);
		const failure = (reason: string, cause?: unknown): Error => {
			const notAttempted = missing.slice(index + 1).map((rest) => rest.dir);
			return new Error(
				`npm publish failed for ${pkg.dir} (${pkg.path}) ${reason}\n` +
					`  published: ${listDirs(published)}\n` +
					`  skipped (already published): ${listDirs(skipped)}\n` +
					`  not attempted: ${listDirs(notAttempted)}\n` +
					"  Fix the cause and rerun `crust publish`; already-published versions are skipped.",
				{ cause },
			);
		};
		let result: RunProcessResult;
		try {
			result = await runNpm(pkg.path, command.slice(1), {
				// npm needs the terminal for interactive browser/OTP authentication; the
				// version lookup above always collects because its stdout is parsed. What npm
				// prints goes to stderr: stdout is this command's, and under --json holds only JSON.
				stdio: process.stdin.isTTY ? "stderr" : "collect",
			});
		} catch (error) {
			throw failure(
				`before npm exited: ${error instanceof Error ? error.message : String(error)}`,
				error,
			);
		}
		printProcessOutput(result, io);
		if (result.exitCode !== 0) {
			throw failure(`with exit code ${result.exitCode ?? 1}`);
		}
		published.push(pkg.dir);
	}

	io.stdout(
		`\n${green("✓")} Published ${bold(String(published.length))} staged package(s), skipped ${bold(String(skipped.length))} already published.`,
	);
}
