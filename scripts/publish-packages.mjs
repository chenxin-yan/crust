#!/usr/bin/env bun
// @ts-check

import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT_DIR = resolve(import.meta.dir, "..");
const REGISTRY = "https://registry.npmjs.org";

// The credentialed job consumes the v1 plan from changesets/action/pack without installing dependencies.
/** @typedef {{ name: string; version: string; tarball: { path: string; integrity: string } }} PackageEntry */

/**
 * @param {string} path
 * @returns {Promise<unknown>}
 */
async function readJson(path) {
	return JSON.parse(await readFile(path, "utf8"));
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
		pkg.kind === "publish" &&
		pkg.access === "public" &&
		pkg.tag === "latest" &&
		typeof pkg.tarball?.path === "string" &&
		/^packages\/[a-z0-9._-]+\.tgz$/.test(pkg.tarball.path) &&
		typeof pkg.tarball.integrity === "string"
	);
}

/** @param {string} directory */
async function readInventory(directory) {
	const plan = await readJson(join(directory, "publish-plan.json"));
	if (
		typeof plan !== "object" ||
		plan === null ||
		!("version" in plan) ||
		plan.version !== 1 ||
		!("plan" in plan) ||
		!Array.isArray(plan.plan) ||
		!plan.plan.every(Array.isArray)
	) {
		throw new Error("Invalid Changesets publish plan.");
	}
	/** @type {unknown[]} */
	const entries = plan.plan.flat();
	if (entries.length === 0 || !entries.every(isPackageEntry)) {
		throw new Error(
			"Invalid release inventory: expected public, stable releases with local tarballs.",
		);
	}
	if (
		new Set(entries.map((pkg) => pkg.name)).size !== entries.length ||
		new Set(entries.map((pkg) => pkg.tarball.path)).size !== entries.length
	) {
		throw new Error("Duplicate package or tarball in release inventory.");
	}
	if (!(await lstat(join(directory, "packages"))).isDirectory()) {
		throw new Error("Expected a regular packages directory.");
	}
	for (const pkg of entries) {
		const file = join(directory, pkg.tarball.path);
		// The plan allows one filename under packages/. Reject links at both levels.
		if (!(await lstat(file)).isFile()) {
			throw new Error(`Release artifact must be a regular file: ${pkg.tarball.path}`);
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
			throw new Error(
				`${pkg.tarball.path} must contain exactly one package/package.json manifest.`,
			);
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
			throw new Error(`${pkg.tarball.path} does not contain ${pkg.name}@${pkg.version}.`);
		}
		// npm publishes under a manifest's own tag field before its configured tag.
		if (packed.tag !== undefined || packed.publishConfig?.tag !== undefined) {
			throw new Error(
				`${pkg.name} sets tag or publishConfig.tag; releases publish with npm's default tag.`,
			);
		}
		const digest = createHash("sha256")
			.update(await readFile(file))
			.digest("base64");
		if (pkg.tarball.integrity !== `sha256-${digest}`) {
			throw new Error(`Integrity mismatch for ${pkg.tarball.path}.`);
		}
	}
	return entries;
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
			join(directory, pkg.tarball.path),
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
		"publish-dir": { type: "string" },
		"dry-run": { type: "boolean", default: false },
	},
});
const { "publish-dir": publishDir, "dry-run": dryRun } = values;
if (!publishDir) {
	throw new Error("Expected --publish-dir <directory>.");
}
await publishPackages(resolve(publishDir), dryRun);
