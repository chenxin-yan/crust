import {
	chmodSync,
	existsSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { isWithin } from "@crustjs/utils/path";

import { planBuild, withStage } from "./build.ts";
import { CRUST_DIR, resolveDistributionTarget, writeJson } from "./distribute.ts";
import { generateLauncher } from "./launcher.ts";
import {
	assertStageMatchesProject,
	readPublishManifest,
	validatePublishManifest,
} from "./publish.ts";
import { BUN_TARGETS, NODE_TARGETS } from "./targets.ts";
import type { TargetTable } from "./targets.ts";

/** Never follow runner-provided links when copying, rewriting or chmod'ing the release. */
function* tree(dir: string, base = ""): Generator<string> {
	for (const entry of readdirSync(join(dir, base), { withFileTypes: true })) {
		const file = join(base, entry.name);
		if (entry.isDirectory()) {
			yield file + sep;
			yield* tree(dir, file);
		} else if (entry.isFile()) {
			yield file;
		} else {
			throw new Error(`Expected a regular file or directory in the stage: ${join(dir, file)}`);
		}
	}
}

function checkCopies(
	source: string,
	expected: Set<string>,
	dest: string,
	actual: Set<string>,
): void {
	for (const file of new Set([...expected, ...actual])) {
		if (
			!expected.has(file) ||
			!actual.has(file) ||
			(!file.endsWith(sep) &&
				!readFileSync(join(source, file)).equals(readFileSync(join(dest, file))))
		) {
			throw new Error(`Mismatched shared files: ${file} differs between ${source} and ${dest}.`);
		}
	}
}

function readStage(dir: string, output: string) {
	const path = realpathSync(dir);
	if (isWithin(output, path) || isWithin(path, output)) {
		throw new Error(`Input stage must be separate from ${output}: ${dir}`);
	}
	const files = [...tree(path)];
	const manifest = readPublishManifest(path);
	if (
		manifest.artifact !== "binary" ||
		!manifest.embeddedRuntimeVersion ||
		manifest.root.dir !== "root"
	) {
		throw new Error(`Expected a binary stage with an embedded runtime version in ${dir}.`);
	}
	const packages = validatePublishManifest(path, manifest);
	const root = packages.at(-1);
	if (!root) {
		throw new Error(`Missing root package in ${dir}.`);
	}
	// The launchers and their optional dependencies are the only target-specific root files.
	const { optionalDependencies: _platforms, ...metadata } = root.packageJson;
	const launchers = new Set(manifest.root.bins.map((bin) => join("root", "bin", `${bin}.js`)));
	const shared = new Set(
		files.filter(
			(file) =>
				file.startsWith(`artifacts${sep}`) ||
				(file.startsWith(`root${sep}`) &&
					file !== join("root", "package.json") &&
					!launchers.has(file)),
		),
	);
	// Assets are directories. Top-level files here are metadata or executables, not copies.
	const assets = (base: string) => {
		const paths = new Set<string>();
		for (const file of files) {
			if (!file.startsWith(base + sep)) {
				continue;
			}
			const asset = file.slice(base.length + 1);
			if (asset.includes(sep) && !(base === "root" && asset.startsWith(`bin${sep}`))) {
				paths.add(asset);
			}
		}
		return paths;
	};
	const expected = assets("root");
	for (const pkg of packages.slice(0, -1)) {
		if (!isDeepStrictEqual(pkg.packageJson.publishConfig, root.packageJson.publishConfig)) {
			throw new Error(`Platform publishConfig does not match the root in ${pkg.path}.`);
		}
		checkCopies(root.path, expected, join(pkg.path, "bin"), assets(join(pkg.dir, "bin")));
	}
	return { path, manifest, root: root.path, metadata, shared };
}

/** Assemble already compiled targets in project order. Inputs are absolute paths to staged trees. */
export async function combine(cwd: string, stages: ReadonlyArray<string>) {
	return withStage(cwd, async (staging, commit) => {
		// AOT limits compilation to the host, not the set of targets we can assemble.
		const plan = planBuild({ artifact: "binary", aot: false }, cwd);
		if (plan.artifact !== "binary") {
			throw new Error("Only binary stages can be combined.");
		}
		const table: TargetTable<string> = plan.runtime === "bun" ? BUN_TARGETS : NODE_TARGETS;
		const targets = plan.targets.map((target) =>
			resolveDistributionTarget(table, staging, plan.userPackageJson.name, target),
		);
		const output = join(realpathSync(cwd), CRUST_DIR);
		const inputs = stages.map((dir) => readStage(dir, output));
		const first = inputs[0];
		if (!first) {
			throw new Error("Provide at least one binary stage.");
		}
		const { manifest } = first;
		const commands = plan.entries.map(({ command }) => command);
		const sources = new Map<string, { path: string; pkg: (typeof manifest.packages)[number] }>();
		for (const input of inputs) {
			const current = input.manifest;
			if (
				current.runtime !== plan.runtime ||
				current.embeddedRuntimeVersion !== manifest.embeddedRuntimeVersion
			) {
				throw new Error(`Mismatched runtime or embedded runtime version in ${input.path}.`);
			}
			if (
				!isDeepStrictEqual(current.root.bins, commands) ||
				!isDeepStrictEqual(current.build, manifest.build) ||
				!isDeepStrictEqual(input.metadata, first.metadata)
			) {
				throw new Error(
					`Incompatible commands, metadata or shared files in ${input.path}. Build all targets from the same revision.`,
				);
			}
			if (input !== first) {
				checkCopies(first.path, first.shared, input.path, input.shared);
			}
			for (const pkg of current.packages) {
				const target = targets.find((item) => item.targetAlias === pkg.target);
				if (
					!target ||
					pkg.dir !== pkg.target ||
					pkg.name !== target.packageName ||
					pkg.os !== target.os ||
					pkg.cpu !== target.cpu ||
					pkg.libc !== target.libc
				) {
					throw new Error(
						`Unexpected target or package metadata for ${pkg.target} in ${input.path}.`,
					);
				}
				if (sources.has(pkg.target)) {
					throw new Error(`Duplicate target ${pkg.target} in ${input.path}.`);
				}
				sources.set(pkg.target, { path: join(input.path, pkg.dir), pkg });
			}
		}
		const order = targets.map((target) => target.targetAlias);
		const ordered = order.map((alias) => {
			const source = sources.get(alias);
			if (!source) {
				throw new Error(
					`Stage is incomplete: missing ${alias}. Provide one build per target in crust.targets.`,
				);
			}
			return source;
		});
		const packages = ordered.map(({ pkg }) => pkg);
		const combined = { ...manifest, packages, publishOrder: [...order, "root"] };
		assertStageMatchesProject(cwd, combined);
		const root = join(staging, "root");
		await cp(first.root, root, { recursive: true });
		const artifacts = join(first.path, "artifacts");
		if (existsSync(artifacts)) {
			await cp(artifacts, join(staging, "artifacts"), { recursive: true });
		}
		writeJson(join(root, "package.json"), {
			...first.metadata,
			optionalDependencies: Object.fromEntries(packages.map((pkg) => [pkg.name, manifest.version])),
		});
		for (const command of commands) {
			const launcher = join(root, "bin", `${command}.js`);
			writeFileSync(launcher, generateLauncher(command, manifest.version, targets));
			chmodSync(launcher, 0o755);
		}
		for (const { pkg, path: source } of ordered) {
			const dest = join(staging, pkg.dir);
			await cp(source, dest, { recursive: true });
			for (const file of Object.values(pkg.bins)) {
				chmodSync(join(dest, file), 0o755);
			}
		}
		validatePublishManifest(staging, combined);
		writeJson(join(staging, "manifest.json"), combined);
		commit();
		return { stageDir: plan.stageDir, targets: order };
	});
}
