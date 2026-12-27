// What a consumer pays for each publishable library package, in two checkouts of this repository:
//   - each public `exports` entry point bundled with Bun.build (tree-shaken, minified) and
//     gzipped: the cost of importing that entry;
//   - small fixture apps (scripts/package-size-fixtures/) bundled the same way against the
//     measured tree: the cost of typical usage.
// Include the CLI's programmatic exports, not the executable.
// Usage: bun scripts/package-size-report.mjs compare <base checkout> <head checkout>
// It prints the report area scripts/perf-report.ts renders.
// @ts-check
import {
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

import { cliFixture } from "./cli-fixture.mjs";

/**
 * @typedef {object} PackageManifest
 * @property {string} name
 * @property {boolean} [private]
 * @property {Record<string, unknown>} [exports]
 * @property {Record<string, string>} [peerDependencies]
 */

/** @typedef {{ name: string; bytes: number; fixture?: string }} Size */
/** @typedef {{ name: string; file: string; define?: Record<string, string> }} ConsumerFixture */

const [mode, baseRoot, headRoot] = process.argv.slice(2);

// Match whole public entries, not package prefixes: standalone libraries keep their names.
const movedEntries = new Map([
	["@crustjs/core", "crustjs"],
	["@crustjs/core/tooling", "crustjs/tooling"],
	["@crustjs/completion", "crustjs/completion"],
	["@crustjs/config", "crustjs/config"],
	["@crustjs/env", "crustjs/env"],
	["@crustjs/extensions", "crustjs/extensions"],
	["@crustjs/extensions/prompts", "crustjs/extensions/prompts"],
	["@crustjs/man", "crustjs/man"],
	["@crustjs/openapi", "crustjs/openapi"],
	["@crustjs/skills", "crustjs/skills"],
	["@crustjs/testing", "crustjs/testing"],
	["@crustjs/testing/interactive", "crustjs/testing/interactive"],
	["@crustjs/crust", "@crustjs/cli"],
	["@crustjs/crust/metadata", "@crustjs/cli/metadata"],
]);

const fixturesDir = join(import.meta.dirname, "package-size-fixtures");
const finishedBuildDefine = { __CRUST_BUILT__: "true" };
// Fixtures use the current API. Each checkout supplies its own import paths and dist.
/** @type {Record<string, ConsumerFixture[]>} */
const consumerFixtures = {
	crustjs: [
		{ name: "cli", file: "core-cli.mjs", define: finishedBuildDefine },
		{ name: "context", file: "core-context.mjs", define: finishedBuildDefine },
		{ name: "error-only", file: "core-error-only.mjs" },
	],
	"crustjs/tooling": [{ name: "tooling-docs", file: "core-tooling-docs.mjs" }],
	"crustjs/completion": [
		{ name: "shell", file: "completion.mjs", define: finishedBuildDefine },
		{ name: "shell with app", file: "completion-app.mjs", define: finishedBuildDefine },
	],
	"crustjs/config": [
		{ name: "one-setting", file: "config-one-setting.mjs" },
		{
			name: "one-setting with app",
			file: "config-one-setting-app.mjs",
			define: finishedBuildDefine,
		},
	],
	"crustjs/env": [{ name: "one-variable", file: "env-one-variable.mjs" }],
	"crustjs/extensions": [
		{ name: "help-only", file: "extensions-help-only.mjs" },
		{ name: "help-version", file: "extensions-help-version.mjs", define: finishedBuildDefine },
		{ name: "telemetry", file: "extensions-telemetry.mjs" },
		{
			name: "telemetry with app",
			file: "extensions-telemetry-app.mjs",
			define: finishedBuildDefine,
		},
	],
	"crustjs/extensions/prompts": [{ name: "prompts", file: "extensions-prompts.mjs" }],
	"crustjs/man": [{ name: "manual", file: "man.mjs", define: finishedBuildDefine }],
	"crustjs/openapi": [{ name: "api", file: "openapi.mjs" }],
	"crustjs/skills": [
		{ name: "skills", file: "skills.mjs", define: finishedBuildDefine },
		{ name: "skills with app", file: "skills-app.mjs", define: finishedBuildDefine },
		{ name: "writeSkills with app", file: "skills-write-app.mjs" },
	],
	"crustjs/testing": [
		{ name: "capture", file: "testing-capture.mjs" },
		{ name: "capture with app", file: "testing-capture-app.mjs" },
	],
	"crustjs/testing/interactive": [
		{ name: "run-interactive", file: "testing-interactive.mjs" },
		{ name: "run-interactive with app", file: "testing-interactive-app.mjs" },
	],
	"@crustjs/cli": [{ name: "build", file: "cli-build.mjs" }],
	"@crustjs/cli/metadata": [{ name: "backend", file: "cli-metadata.mjs" }],
	"@crustjs/format": [{ name: "string-width", file: "style-string-width.mjs" }],
	"@crustjs/prompts/testing": [{ name: "prompt-io", file: "prompts-testing.mjs" }],
	"@crustjs/store": [{ name: "one-field", file: "store-one-field.mjs" }],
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

/**
 * @param {string} consumerRoot
 * @param {Array<[string, PackageManifest]>} packages
 */
async function bundleEntries(consumerRoot, packages) {
	/** @type {Map<string, Size & { external: string[]; label: string }>} */
	const entries = new Map();
	for (const [, pkg] of packages) {
		if (pkg.private) {
			continue;
		}
		for (const entry of Object.keys(pkg.exports ?? {})) {
			const specifier = `${pkg.name}${entry.slice(1)}`;
			const file = Bun.resolveSync(specifier, consumerRoot);
			if (!/\.(js|mjs|cjs)$/.test(file)) {
				continue;
			}
			const key = movedEntries.get(specifier) ?? specifier;
			if (entries.has(key)) {
				throw new Error(`Multiple entries map to ${key}`);
			}
			// Core is internal to the consolidated framework. Bundle it on the old
			// side too, but leave unrelated peers to the consumer as before.
			const external = Object.keys(pkg.peerDependencies ?? {}).filter(
				(peer) => !(peer === "@crustjs/core" && key.startsWith("crustjs/")),
			);
			const bytes = await gzippedBundle(file, external, undefined, specifier);
			// Keep legacy fixture labels for old vs old reports.
			const label = key === specifier ? key : pkg.name;
			entries.set(key, { name: specifier, bytes, external, label });
		}
	}
	return entries;
}

/**
 * @param {string} consumerRoot
 * @param {Awaited<ReturnType<typeof bundleEntries>>} entries
 */
async function bundleConsumers(consumerRoot, entries) {
	// Only these consumers moved, not the entire style or interactive entry.
	const imports = new Map(entries);
	const style = entries.get("@crustjs/style");
	if (style && !entries.has("@crustjs/format")) {
		imports.set("@crustjs/format", style);
	}
	const interactive = entries.get("crustjs/testing/interactive");
	if (
		interactive?.name === "@crustjs/testing/interactive" &&
		!entries.has("@crustjs/prompts/testing")
	) {
		imports.set("@crustjs/prompts/testing", interactive);
	}
	/** @type {Map<string, Size>} */
	const consumers = new Map();
	for (const [key, fixtures] of Object.entries(consumerFixtures)) {
		const target = imports.get(key);
		if (!target) {
			continue;
		}
		// Stage siblings together: executable apps import their standalone extension fixtures.
		for (const { file } of fixtures) {
			const entry = join(consumerRoot, file);
			let source = readFileSync(join(fixturesDir, file), "utf8");
			for (const [path, { name: specifier }] of imports) {
				if (path !== specifier) {
					source = source.replaceAll(`from "${path}"`, `from "${specifier}"`);
				}
			}
			const core = imports.get("crustjs");
			writeFileSync(entry, core ? cliFixture(source, consumerRoot, core.name) : source);
		}
		for (const { name, file, define } of fixtures) {
			const bytes = await gzippedBundle(join(consumerRoot, file), target.external, define, file);
			consumers.set(file, { name: target.label, fixture: name, bytes });
		}
	}
	return consumers;
}

/** @param {string} root */
async function measure(root) {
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
		const entries = await bundleEntries(consumerRoot, all);
		const consumers = await bundleConsumers(consumerRoot, entries);
		return { entries, consumers };
	} finally {
		rmSync(consumerRoot, { recursive: true, force: true });
	}
}

if (mode !== "compare" || baseRoot === undefined || headRoot === undefined) {
	console.error("usage: package-size-report.mjs compare <base checkout> <head checkout>");
	process.exit(1);
}
const [base, head] = [await measure(baseRoot), await measure(headRoot)];
/** @type {Array<import("./perf-report.ts").Measurement>} */
const rows = [];
// Match by migrated entry or fixture file, but label rows as imported in the head.
/**
 * @param {Map<string, Size>} before
 * @param {Map<string, Size>} after
 * @param {string} group
 */
function list(before, after, group) {
	const both = new Map([...before, ...after]);
	const sorted = [...both].toSorted((a, b) => a[1].name.localeCompare(b[1].name));
	for (const [key, { name, fixture }] of sorted) {
		rows.push({
			name: fixture ? `\`${name}\` ${fixture} fixture` : `\`${name}\``,
			group,
			unit: "bytes",
			base: before.get(key)?.bytes,
			pr: after.get(key)?.bytes,
		});
	}
}
list(base.entries, head.entries, "Package entry points · gzip");
list(base.consumers, head.consumers, "Example apps · gzip");
/** @type {import("./perf-report.ts").ReportArea} */
const area = {
	title: "Bundle size",
	rows,
};
console.log(JSON.stringify(area, null, 2));
