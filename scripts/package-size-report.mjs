// Measure what consumers actually pay for publishable library packages:
//   - bundle: each public `exports` entrypoint bundled with Bun.build
//     (tree-shaken, minified) and gzipped — the cost of importing that entry.
//   - consumers: small fixture apps (scripts/package-size-fixtures/) bundled
//     the same way against the measured tree — the cost of typical usage.
// CLI packages (with a bin field) are excluded: nobody imports them.
// Usage:
//   bun scripts/package-size-report.mjs sizes [rootDir] > sizes.json
//   bun scripts/package-size-report.mjs sizes-published [rootDir] > base.json
//   bun scripts/package-size-report.mjs compare base.json head.json > area.json
// `compare` prints the report area scripts/perf-report.ts renders.
// `sizes-published` measures the latest npm-published version of each
// workspace package (used on changeset release PRs, where the code diff
// against main is empty and the meaningful base is the last release).
// Each release is installed separately: latest versions across packages may
// require incompatible peers and need not form one valid dependency tree.
// @ts-check
import { execFileSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * @typedef {object} PackageManifest
 * @property {string} name
 * @property {string} [version]
 * @property {boolean} [private]
 * @property {unknown} [bin]
 * @property {Record<string, any>} [exports] Entry targets are paths or condition objects.
 * @property {Record<string, string>} [dependencies]
 * @property {Record<string, string>} [peerDependencies]
 */

/**
 * @typedef {object} PackageSizes
 * @property {Record<string, number>} [entries]
 * @property {Record<string, number>} [consumers]
 */

/** @typedef {{ name: string; file: string; define?: Record<string, string> }} ConsumerFixture */

const [mode, ...args] = process.argv.slice(2);

const fixturesDir = join(import.meta.dirname, "package-size-fixtures");
// What `crust build` defines for finished Bun/Node bundles, so build-only
// branches in core are dead code for the CLI fixture as they are in real apps.
const finishedBuildDefine = {
	__CRUST_BUILT__: "true",
	// The marker a measured base ref older than `__CRUST_BUILT__` reads.
	// TODO: remove once no compared base predates the release that ships `__CRUST_BUILT__`.
	"process.env.CRUST_INTERNAL_BUILD": '"1"',
};
// Consumer fixtures per package. Packages absent from the measured tree are
// simply never visited, so older base refs need no fixture support. They are
// unchecked .mjs because Bun bundles them against the measured tree, which may
// be an older release than the @crustjs/core scripts/ type-checks against.
/** @type {Record<string, ConsumerFixture[]>} */
const consumerFixtures = {
	"@crustjs/config": [{ name: "one-setting", file: "config-one-setting.mjs" }],
	"@crustjs/core": [
		{ name: "cli", file: "core-cli.mjs", define: finishedBuildDefine },
		{ name: "error-only", file: "core-error-only.mjs" },
		{ name: "tooling-docs", file: "core-tooling-docs.mjs" },
	],
	"@crustjs/extensions": [
		{ name: "help-only", file: "extensions-help-only.mjs" },
		{ name: "help-version", file: "extensions-help-version.mjs", define: finishedBuildDefine },
		{ name: "telemetry", file: "extensions-telemetry.mjs" },
	],
	"@crustjs/store": [{ name: "one-field", file: "store-one-field.mjs" }],
	"@crustjs/style": [{ name: "string-width", file: "style-string-width.mjs" }],
};

/** @type {(dir: string) => PackageManifest} */
const readPackage = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));

// Every workspace package dir with a package.json, as [pkgDir, manifest].
/**
 * @param {string} root
 * @returns {Array<[string, PackageManifest]>}
 */
function packageDirs(root) {
	/** @type {Array<[string, PackageManifest]>} */
	const out = [];
	for (const dir of readdirSync(join(root, "packages"))) {
		const pkgDir = join(root, "packages", dir);
		try {
			out.push([pkgDir, readPackage(pkgDir)]);
		} catch {
			// not a package dir (no package.json)
		}
	}
	return out;
}

// Publishable subset of packageDirs() pairs.
/** @type {(packages: Array<[string, PackageManifest]>) => Array<[string, PackageManifest]>} */
const publishable = (packages) => packages.filter(([, pkg]) => !pkg.private && !pkg.bin);

/**
 * @param {string} entrypoint
 * @param {string[]} external
 * @param {Record<string, string> | undefined} define
 * @param {string} label
 */
async function gzippedBundle(entrypoint, external, define = {}, label) {
	const result = await Bun.build({
		entrypoints: [entrypoint],
		target: "bun",
		minify: true,
		external,
		define,
	});
	if (!result.success) {
		throw new AggregateError(result.logs, `Bun.build failed for ${label}`);
	}
	let size = 0;
	for (const artifact of result.outputs) {
		size += gzipSync(Buffer.from(await artifact.arrayBuffer())).length;
	}
	return size;
}

// Peers are provided by the consumer and measured in their own row;
// inlining them would double-count and make this row churn on their PRs.
/** @type {(pkg: PackageManifest) => string[]} */
const peers = (pkg) => Object.keys(pkg.peerDependencies ?? {});

// Gzipped size of each public `exports` entrypoint, bundled from pkgDir.
/**
 * @param {string} pkgDir
 * @param {PackageManifest} pkg
 */
async function bundleEntries(pkgDir, pkg) {
	/** @type {Record<string, number>} */
	const entries = {};
	for (const [entry, target] of Object.entries(pkg.exports ?? {})) {
		const file = target?.import ?? target;
		if (!file || !/\.(js|mjs|cjs)$/.test(file)) {
			continue;
		}
		entries[entry] = await gzippedBundle(
			resolve(pkgDir, file),
			peers(pkg),
			undefined,
			`${pkg.name}${entry.slice(1)}`,
		);
	}
	return entries;
}

// Gzipped size of each consumer fixture for pkg. consumerRoot is a directory
// whose node_modules resolves pkg.name to the measured tree's artifacts, so
// measuring base never picks up head's dist by accident.
/**
 * @param {string} consumerRoot
 * @param {PackageManifest} pkg
 */
async function bundleConsumers(consumerRoot, pkg) {
	/** @type {Record<string, number>} */
	const consumers = {};
	for (const { name, file, define } of consumerFixtures[pkg.name] ?? []) {
		const entry = join(consumerRoot, file);
		copyFileSync(join(fixturesDir, file), entry);
		consumers[name] = await gzippedBundle(
			entry,
			peers(pkg),
			define,
			`${pkg.name} consumer ${name}`,
		);
	}
	return consumers;
}

// The published version `spec` names; npm's JSON error is on the thrown error's stdout.
/** @type {(spec: string, cwd: string) => string} */
const publishedVersion = (spec, cwd) =>
	JSON.parse(
		execFileSync("npm", ["pack", "--dry-run", "--json", spec], {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}),
	)[0].version;

/** @param {string} root */
async function measure(root) {
	/** @type {Record<string, PackageSizes>} */
	const out = {};
	const all = packageDirs(root);
	// Consumer root: node_modules symlinks to this tree's package dirs. Bun
	// resolves through the symlink, so transitive workspace deps come from each
	// package's own node_modules, exactly as bundleEntries does.
	const consumerRoot = mkdtempSync(join(tmpdir(), "pkg-size-consumer-"));
	try {
		for (const [pkgDir, pkg] of all) {
			const link = join(consumerRoot, "node_modules", pkg.name);
			mkdirSync(dirname(link), { recursive: true });
			symlinkSync(resolve(pkgDir), link);
		}
		for (const [pkgDir, pkg] of publishable(all)) {
			out[pkg.name] = {
				entries: await bundleEntries(pkgDir, pkg),
				consumers: await bundleConsumers(consumerRoot, pkg),
			};
		}
	} finally {
		rmSync(consumerRoot, { recursive: true, force: true });
	}
	return out;
}

/** @param {string} root */
async function measurePublished(root) {
	/** @type {Record<string, PackageSizes>} */
	const out = {};
	for (const [, pkg] of publishable(packageDirs(root))) {
		let version;
		try {
			version = publishedVersion(`${pkg.name}@latest`, root);
		} catch (error) {
			const stdout =
				typeof error === "object" && error !== null && "stdout" in error ? error.stdout : undefined;
			if (typeof stdout === "string" && stdout && JSON.parse(stdout).error?.code === "E404") {
				continue;
			}
			throw error;
		}
		/** @type {PackageSizes} */
		const sizes = {};
		out[pkg.name] = sizes;

		const tmp = mkdtempSync(join(tmpdir(), "pkg-size-published-"));
		try {
			writeFileSync(
				join(tmp, "package.json"),
				JSON.stringify({
					name: "published-size-probe",
					dependencies: { [pkg.name]: version },
				}),
			);
			execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], {
				cwd: tmp,
				stdio: ["ignore", "ignore", "inherit"],
			});
			const pkgDir = join(tmp, "node_modules", pkg.name);
			const installed = readPackage(pkgDir);
			sizes.entries = await bundleEntries(pkgDir, installed);
			sizes.consumers = await bundleConsumers(tmp, installed);
		} finally {
			rmSync(tmp, { recursive: true, force: true });
		}
	}
	return out;
}

if (mode === "sizes") {
	console.log(JSON.stringify(await measure(args[0] ?? "."), null, 2));
} else if (mode === "sizes-published") {
	console.log(JSON.stringify(await measurePublished(args[0] ?? "."), null, 2));
} else if (mode === "compare") {
	const [base, head] = args.map((f) => JSON.parse(readFileSync(f, "utf8")));
	/** @type {Array<import("./perf-report.ts").Measurement>} */
	const rows = [];
	// Every entry point and fixture either of them has: one the PR removes keeps its row.
	/** @type {(key: "entries" | "consumers", group: string, title: (name: string, key: string) => string) => void} */
	const list = (key, group, title) => {
		for (const name of [...new Set([...Object.keys(base), ...Object.keys(head)])].toSorted()) {
			const [before, after] = [base[name]?.[key] ?? {}, head[name]?.[key] ?? {}];
			for (const measured of [
				...new Set([...Object.keys(before), ...Object.keys(after)]),
			].toSorted()) {
				rows.push({
					name: title(name, measured),
					group,
					unit: "bytes",
					base: before[measured],
					pr: after[measured],
				});
			}
		}
	};
	list(
		"entries",
		"Each entry point, bundled alone (minified + gzip)",
		(name, entry) => `\`${name}${entry.slice(1)}\``,
	);
	list(
		"consumers",
		"Fixture apps (minified + gzip)",
		(name, fixture) => `\`${name}\` ${fixture} fixture`,
	);
	/** @type {import("./perf-report.ts").ReportArea} */
	const area = {
		title: "Bundle size",
		notes: [
			"The fixture apps are in `scripts/package-size-fixtures/`, bundled against the measured tree; `cli` has the define `crust build` applies (`__CRUST_BUILT__`).",
		],
		rows,
	};
	console.log(JSON.stringify(area, null, 2));
} else {
	console.error(
		"usage: package-size-report.mjs sizes|sizes-published [rootDir] | compare <base.json> <head.json>",
	);
	process.exit(1);
}
