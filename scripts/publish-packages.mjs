#!/usr/bin/env bun
// @ts-check

import { glob, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT_DIR = resolve(import.meta.dir, "..");
const REGISTRY = "https://registry.npmjs.org";

/**
 * @typedef {object} WorkspacePackage
 * @property {string} name
 * @property {string} version
 * @property {string} dir
 * @property {boolean} [private]
 * @property {Record<string, string>} [scripts]
 * @property {Record<string, string>} [dependencies]
 * @property {Record<string, string>} [optionalDependencies]
 * @property {Record<string, string>} [peerDependencies]
 */

/** @typedef {{ name: string; version: string; file: string }} PackageEntry */

/**
 * @param {string} path
 * @returns {Promise<unknown>}
 */
async function readJson(path) {
	return JSON.parse(await readFile(path, "utf8"));
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, string>}
 */
function isStringRecord(value) {
	return (
		typeof value === "object" &&
		value !== null &&
		!Array.isArray(value) &&
		Object.values(value).every((entry) => typeof entry === "string")
	);
}

/**
 * Checks the package.json fields packing reads; others pass through unchecked.
 * @param {unknown} value
 * @returns {value is Omit<WorkspacePackage, "dir">}
 */
function isWorkspacePackageJson(value) {
	return (
		typeof value === "object" &&
		value !== null &&
		"name" in value &&
		typeof value.name === "string" &&
		"version" in value &&
		typeof value.version === "string" &&
		(!("private" in value) || typeof value.private === "boolean") &&
		(!("scripts" in value) || isStringRecord(value.scripts)) &&
		(!("dependencies" in value) || isStringRecord(value.dependencies)) &&
		(!("optionalDependencies" in value) || isStringRecord(value.optionalDependencies)) &&
		(!("peerDependencies" in value) || isStringRecord(value.peerDependencies))
	);
}

async function loadWorkspacePackages() {
	const workspace = Bun.YAML.parse(await readFile(join(ROOT_DIR, "pnpm-workspace.yaml"), "utf8"));
	const patterns =
		typeof workspace === "object" && workspace !== null && "packages" in workspace
			? workspace.packages
			: undefined;
	if (
		!Array.isArray(patterns) ||
		patterns.length === 0 ||
		!patterns.every((pattern) => typeof pattern === "string" && pattern !== "")
	) {
		throw new Error("pnpm-workspace.yaml must list workspace package patterns.");
	}
	/** @type {WorkspacePackage[]} */
	const packages = [];
	for await (const file of glob(
		patterns.map((pattern) => `${pattern}/package.json`),
		{ cwd: ROOT_DIR },
	)) {
		const packageJson = await readJson(join(ROOT_DIR, file));
		// Only `true` skips a package; a `private` that is not a boolean fails the check below.
		if (
			typeof packageJson === "object" &&
			packageJson !== null &&
			"private" in packageJson &&
			packageJson.private === true
		) {
			continue;
		}
		if (!isWorkspacePackageJson(packageJson)) {
			throw new Error(
				`${file} must have string name and version fields, a boolean private field if any, and string maps for scripts and dependencies.`,
			);
		}
		packages.push({ ...packageJson, dir: join(ROOT_DIR, dirname(file)) });
	}
	return packages;
}

/**
 * @param {WorkspacePackage[]} packages
 * @returns {WorkspacePackage[]}
 */
function sortPackagesForPublish(packages) {
	/** @type {Map<string, Set<string>>} */
	const dependents = new Map();
	/** @type {Map<string, number>} */
	const indegree = new Map();
	for (const pkg of packages) {
		dependents.set(pkg.name, new Set());
		indegree.set(pkg.name, 0);
	}
	for (const pkg of packages) {
		const dependencies = {
			...pkg.dependencies,
			...pkg.optionalDependencies,
			...pkg.peerDependencies,
		};
		for (const dependency of Object.keys(dependencies)) {
			const dependencyDependents = dependents.get(dependency);
			if (dependencyDependents) {
				dependencyDependents.add(pkg.name);
				indegree.set(pkg.name, (indegree.get(pkg.name) ?? 0) + 1);
			}
		}
	}
	const queue = packages
		.filter((pkg) => indegree.get(pkg.name) === 0)
		.map((pkg) => pkg.name)
		.toSorted();
	const orderedNames = [];
	for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
		orderedNames.push(current);
		for (const dependent of dependents.get(current) ?? []) {
			const remaining = (indegree.get(dependent) ?? 0) - 1;
			indegree.set(dependent, remaining);
			if (remaining === 0) {
				queue.push(dependent);
				queue.sort();
			}
		}
	}
	if (orderedNames.length !== packages.length) {
		throw new Error(
			"Unable to determine publish order due to a dependency cycle or duplicate package name.",
		);
	}
	const packagesByName = new Map(packages.map((pkg) => [pkg.name, pkg]));
	return orderedNames.flatMap((name) => packagesByName.get(name) ?? []);
}

/**
 * @param {string[]} args
 * @param {string} [cwd]
 * @param {boolean} [allowFailure]
 */
async function runCommand(args, cwd = ROOT_DIR, allowFailure = false) {
	const proc = Bun.spawn(args, { cwd, stdout: "pipe", stderr: "pipe" });
	const [exitCode, stdout, stderr] = await Promise.all([
		proc.exited,
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	if (exitCode !== 0 && !allowFailure) {
		throw new Error(`${args.join(" ")} failed (${exitCode}): ${stderr || stdout}`);
	}
	return { exitCode, stdout, stderr };
}

/** @param {string} directory */
async function packPackages(directory) {
	await mkdir(directory, { recursive: true });
	if ((await readdir(directory)).length > 0) {
		throw new Error(`Pack directory must be empty: ${directory}`);
	}
	// Only the unprivileged pack job loads workspace code and runs lifecycle hooks.
	const { assertStageMatchesProject, readPublishManifest, validatePublishManifest } =
		await import("../packages/crust/src/publish.ts");
	/** @type {PackageEntry[]} */
	const inventory = [];
	for (const pkg of sortPackagesForPublish(await loadWorkspacePackages())) {
		/** @type {Array<{ path: string; packageJson: { name: string; version: string } }>} */
		let entries = [{ path: pkg.dir, packageJson: pkg }];
		if (pkg.scripts?.release) {
			const stageDir = join(pkg.dir, ".crust");
			const manifest = readPublishManifest(stageDir);
			assertStageMatchesProject(pkg.dir, manifest);
			entries = validatePublishManifest(stageDir, manifest);
		}
		for (const entry of entries) {
			const { name, version } = entry.packageJson;
			const file = `${inventory.length}.tgz`;
			console.log(`Packing ${name}@${version}`);
			// pnpm rewrites workspace/catalog ranges; prepack hooks include LICENSE files.
			await runCommand(["pnpm", "pack", "--out", join(directory, file)], entry.path);
			inventory.push({ name, version, file });
		}
	}
	if (inventory.length === 0) {
		throw new Error("No public packages found.");
	}
	// An incomplete pack must never leave an uploadable inventory.
	await writeFile(join(directory, "packages.json"), `${JSON.stringify(inventory, null, 2)}\n`);
}

/**
 * @param {any} pkg
 * @returns {pkg is PackageEntry}
 */
function isPackageEntry(pkg) {
	return (
		pkg !== null &&
		typeof pkg === "object" &&
		typeof pkg.name === "string" &&
		/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name) &&
		typeof pkg.version === "string" &&
		/^\d+\.\d+\.\d+$/.test(pkg.version) &&
		typeof pkg.file === "string" &&
		/^\d+\.tgz$/.test(pkg.file)
	);
}

/** @param {string} directory */
async function readInventory(directory) {
	const packages = await readJson(join(directory, "packages.json"));
	if (!Array.isArray(packages) || packages.length === 0 || !packages.every(isPackageEntry)) {
		throw new Error(
			"Invalid release inventory: expected named stable versions and local tarball filenames.",
		);
	}
	if (
		new Set(packages.map((pkg) => pkg.name)).size !== packages.length ||
		new Set(packages.map((pkg) => pkg.file)).size !== packages.length
	) {
		throw new Error("Duplicate package or tarball in release inventory.");
	}
	for (const pkg of packages) {
		const file = join(directory, pkg.file);
		// Basename-only paths plus lstat reject traversal, directories and symlinks.
		if (!(await lstat(file)).isFile()) {
			throw new Error(`Release artifact must be a regular file: ${pkg.file}`);
		}
		// npm publishes the identity packed in the archive, so it must be the inventory's.
		// npm drops each entry's first path component and reads the root package.json, so
		// count every entry that could land there; a non-plain nested path counts too.
		const listing = await runCommand(["tar", "-tzf", file]);
		const manifests = listing.stdout.split("\n").filter((name) => {
			const rest = name.split("/").slice(1);
			return (
				rest.at(-1)?.endsWith("package.json") &&
				(rest.length === 1 ||
					rest.some((part) => part === "" || part === "." || part === ".." || /[:\\]/.test(part)))
			);
		});
		if (manifests.length !== 1 || manifests[0] !== "package/package.json") {
			throw new Error(`${pkg.file} must contain exactly one package/package.json manifest.`);
		}
		// Read to stdout, never extracted.
		const { stdout } = await runCommand(["tar", "-xzOf", file, "package/package.json"]);
		/** @type {any} */
		let packed;
		try {
			packed = JSON.parse(stdout);
		} catch {
			// Reported as a mismatch below.
		}
		if (packed?.name !== pkg.name || packed?.version !== pkg.version) {
			throw new Error(`${pkg.file} does not contain ${pkg.name}@${pkg.version}.`);
		}
		// npm publishes under a manifest's own tag field before its configured tag.
		if (packed.tag !== undefined || packed.publishConfig?.tag !== undefined) {
			throw new Error(
				`${pkg.name} sets tag or publishConfig.tag; releases publish with npm's default tag.`,
			);
		}
	}
	return packages;
}

// Only while no config sets tag does npm refuse to move latest below a higher
// published version; any setting, even latest, lifts that refusal.
async function assertDefaultNpmTag() {
	// `npm config ls` lists every non-default setting, overridden ones prefixed with "; ".
	// Ambient json or long settings would change that listing.
	const { stdout } = await runCommand(["npm", "config", "ls", "--json=false", "--long=false"]);
	if (/^(?:; )?tag = /m.test(stdout)) {
		throw new Error("Unset npm's tag setting: releases publish with npm's default tag.");
	}
}

/** @param {string} name */
function registryArgs(name) {
	// Repository releases target public npm, regardless of ambient npmrc settings.
	// Both commands get the same explicit scope/registry overrides.
	return [
		`--registry=${REGISTRY}`,
		"--scope=",
		...(name.startsWith("@") ? [`--${name.split("/")[0]}:registry=${REGISTRY}`] : []),
	];
}

/**
 * @param {string} directory
 * @param {boolean} dryRun
 */
async function publishPackages(directory, dryRun) {
	const packages = await readInventory(directory);
	await assertDefaultNpmTag();
	/** @type {PackageEntry[]} */
	const missing = [];
	for (const pkg of packages) {
		const spec = `${pkg.name}@${pkg.version}`;
		const result = await runCommand(
			["npm", "view", spec, "version", "--json", ...registryArgs(pkg.name)],
			ROOT_DIR,
			true,
		);
		let body;
		try {
			body = JSON.parse(result.stdout);
		} catch {
			throw new Error(`Inconclusive npm lookup for ${spec}: ${result.stderr || result.stdout}`);
		}
		if (result.exitCode === 0 && body === pkg.version) {
			console.log(`Already published: ${spec}`);
		} else if (result.exitCode !== 0 && body?.error?.code === "E404") {
			missing.push(pkg);
		} else {
			throw new Error(`Could not check ${spec}: ${result.stderr || result.stdout}`);
		}
	}
	if (dryRun) {
		console.log(`Dry run: ${missing.length} package versions would be published.`);
		return;
	}
	for (const pkg of missing) {
		console.log(`Publishing ${pkg.name}@${pkg.version}`);
		await runCommand([
			"npm",
			"publish",
			join(directory, pkg.file),
			"--ignore-scripts",
			// An ambient dry-run setting would skip the upload and still exit 0.
			"--dry-run=false",
			// An ambient force setting would lift npm's refusal to move latest backwards.
			"--force=false",
			"--access",
			"public",
			...registryArgs(pkg.name),
		]);
	}
	console.log(
		`Published ${missing.length} package versions. Cohort is ready for Changesets tagging.`,
	);
}

const { values } = parseArgs({
	args: process.argv.slice(2),
	options: {
		"pack-dir": { type: "string" },
		"publish-dir": { type: "string" },
		"dry-run": { type: "boolean", default: false },
	},
});
const { "pack-dir": packDir, "publish-dir": publishDir, "dry-run": dryRun } = values;
if (packDir && !publishDir && !dryRun) {
	await packPackages(resolve(packDir));
} else if (publishDir && !packDir) {
	await publishPackages(resolve(publishDir), dryRun);
} else {
	throw new Error("Choose --pack-dir <empty directory> or --publish-dir <directory> [--dry-run].");
}
