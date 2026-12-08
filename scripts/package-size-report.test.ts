import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/tests/bounded-process.ts";
import { isJsonObject, parseJsonText } from "../packages/utils/src/json.ts";
import type { JsonObject, JsonValue } from "../packages/utils/src/json.ts";

const testRoot = join(tmpdir(), `package-size-report-${process.pid}`);
const fixtureRoot = join(testRoot, "fixture");
const fakeBin = join(testRoot, "bin");
const installArgs = join(testRoot, "install-args.json");
const reportScript = join(import.meta.dirname, "package-size-report.mjs");

// Fake npm: `pack` reports the optional `x-unpacked` field of the cwd package
// (2 when absent) so tests can assert dependency accounting. `install` lays
// out the manifests in FAKE_NPM_TREE (relative path -> manifest) when set, so
// a test can shape a nested/hoisted node_modules tree.
const fakeNpm = `#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
if (args[0] === "pack") {
	if (process.env.FAKE_NPM_ERROR) {
		console.log(JSON.stringify({ error: { code: process.env.FAKE_NPM_ERROR } }));
		process.exit(1);
	}
	const spec = args.slice(1).find((arg) => !arg.startsWith("--"));
	const unpackedSize = spec ? 2 : (JSON.parse(readFileSync("package.json", "utf8"))["x-unpacked"] ?? 2);
	console.log(JSON.stringify([{ version: "1.0.0", size: 1, unpackedSize }]));
} else if (args[0] === "install") {
	writeFileSync(process.env.NPM_ARGS_FILE, JSON.stringify(args));
	const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));
	// These fixtures represent releases with incompatible peer requirements.
	if (Object.keys(dependencies).length > 1) {
		console.error("ERESOLVE: conflicting peer dependencies");
		process.exit(1);
	}
	const [[name, version]] = Object.entries(dependencies);
	if (version !== "1.0.0") {
		console.error("Expected the version measured by npm pack");
		process.exit(1);
	}
	const tree = process.env.FAKE_NPM_TREE
		? JSON.parse(process.env.FAKE_NPM_TREE)
		: { [join("node_modules", name, "package.json")]: { name, version, exports: {} } };
	for (const [path, manifest] of Object.entries(tree)) {
		mkdirSync(join(process.cwd(), path, ".."), { recursive: true });
		writeFileSync(join(process.cwd(), path), JSON.stringify(manifest));
	}
}
`;

// The package.json fields the report reads, plus the fake npm's `x-unpacked`.
type Manifest = {
	name: string;
	exports?: Record<string, { import: string }>;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	"x-unpacked"?: number;
};

function writePackage(root: string, dir: string, manifest: Manifest) {
	const pkgDir = join(root, "packages", dir);
	mkdirSync(pkgDir, { recursive: true });
	writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ exports: {}, ...manifest }));
	return pkgDir;
}

// A stand-in @crustjs/core whose dist satisfies the consumer fixtures; `pad`
// changes the retained code so bundles from different roots are told apart.
function writeFakeCore(root: string, pad: number) {
	const pkgDir = writePackage(root, "core", {
		name: "@crustjs/core",
		exports: { ".": { import: "./dist/index.js" }, "./tooling": { import: "./dist/tooling.js" } },
	});
	const padding = JSON.stringify(Array.from({ length: pad }, (_, i) => i * 7919));
	mkdirSync(join(pkgDir, "dist"));
	writeFileSync(
		join(pkgDir, "dist", "index.js"),
		`export class Crust { flags() { return this; } action() { return this; } async execute() {} }
export const defineFlag = (name, spec) => ({ name, ...spec });
export class CrustError extends Error { hint = ${padding}; }
`,
	);
	writeFileSync(
		join(pkgDir, "dist", "tooling.js"),
		`export const buildCommandDocumentation = () => ${padding};\n`,
	);
}

beforeEach(() => {
	rmSync(testRoot, { recursive: true, force: true });
	mkdirSync(fakeBin, { recursive: true });
	writePackage(fixtureRoot, "fixture", { name: "@fixture/package" });
	const npm = join(fakeBin, "npm");
	writeFileSync(npm, fakeNpm);
	chmodSync(npm, 0o755);
});

afterEach(reapBoundedProcesses);

afterAll(() => rmSync(testRoot, { recursive: true, force: true }));

function run(cmd: Array<string>, errorCode?: string, tree?: Record<string, Manifest>) {
	const env: NodeJS.ProcessEnv = {
		...process.env,
		PATH: `${fakeBin}:${process.env.PATH}`,
		NPM_ARGS_FILE: installArgs,
	};
	if (errorCode) {
		env.FAKE_NPM_ERROR = errorCode;
	}
	if (tree) {
		env.FAKE_NPM_TREE = JSON.stringify(tree);
	}
	return runBoundedProcess("bun", [reportScript, ...cmd], { env, timeout: 4000 });
}

/** The object a report holds under `key`, or an error that names the key. */
function entry(report: JsonValue, key: string): JsonObject {
	const value = isJsonObject(report) ? report[key] : undefined;
	if (!isJsonObject(value)) {
		throw new Error(`Expected an object at ${key}, found ${JSON.stringify(value)}`);
	}
	return value;
}

/** The bundled size of one consumer fixture, or an error that names the fixture. */
function bytes(consumers: JsonObject, fixture: string): number {
	const size = consumers[fixture];
	if (typeof size !== "number") {
		throw new Error(`Expected a size for ${fixture}, found ${JSON.stringify(size)}`);
	}
	return size;
}

async function runJson(cmd: Array<string>) {
	const result = await run(cmd);
	expect(result.stderr).toBe("");
	expect(result.exitCode).toBe(0);
	return parseJsonText(result.stdout);
}

describe("sizes", () => {
	it("counts the workspace dependency graph once and excludes peers", async () => {
		writePackage(fixtureRoot, "a", {
			name: "@fixture/a",
			"x-unpacked": 100,
			dependencies: { "@fixture/b": "workspace:^", "@fixture/d": "workspace:*" },
			peerDependencies: { "@fixture/c": "workspace:*" },
		});
		writePackage(fixtureRoot, "b", {
			name: "@fixture/b",
			"x-unpacked": 10,
			dependencies: { "@fixture/d": "workspace:^" },
		});
		writePackage(fixtureRoot, "c", { name: "@fixture/c", "x-unpacked": 1000 });
		writePackage(fixtureRoot, "d", { name: "@fixture/d", "x-unpacked": 1 });

		const sizes = await runJson(["sizes", fixtureRoot]);
		expect(entry(sizes, "@fixture/a")).toEqual({
			entries: {},
			consumers: {},
			tarball: 1,
			unpacked: 100,
			footprint: 111,
		});
		expect(entry(sizes, "@fixture/b").footprint).toBe(11);
		expect(entry(sizes, "@fixture/c").footprint).toBe(1000);
	});

	it("bundles consumer fixtures against the given root's artifacts", async () => {
		const otherRoot = join(testRoot, "other");
		writeFakeCore(fixtureRoot, 1);
		writeFakeCore(otherRoot, 2000);

		const sizes = await runJson(["sizes", fixtureRoot]);
		const small = entry(entry(sizes, "@crustjs/core"), "consumers");
		const large = entry(entry(await runJson(["sizes", otherRoot]), "@crustjs/core"), "consumers");
		expect(Object.keys(small).toSorted()).toEqual(["cli", "error-only", "tooling-docs"]);
		for (const fixture of ["error-only", "tooling-docs"]) {
			expect(bytes(small, fixture)).toBeGreaterThan(0);
			expect(bytes(large, fixture)).toBeGreaterThan(bytes(small, fixture) + 1000);
		}
		expect(entry(sizes, "@fixture/package").consumers).toEqual({});
	});
});

/** An installed package's manifest for the fake npm's `FAKE_NPM_TREE`. */
function installedManifest(name: string, unpacked: number, dependencies?: Record<string, string>) {
	const fields: Manifest = { name, exports: {}, "x-unpacked": unpacked };
	if (dependencies) {
		fields.dependencies = dependencies;
	}
	return fields;
}

describe("sizes-published", () => {
	it("only treats npm E404 responses as unpublished", async () => {
		const notFound = await run(["sizes-published", fixtureRoot], "E404");
		expect(notFound.exitCode).toBe(0);
		expect(JSON.parse(notFound.stdout)).toEqual({});
		expect((await run(["sizes-published", fixtureRoot], "E503")).exitCode).not.toBe(0);
	});

	it("disables lifecycle scripts when installing published packages", async () => {
		expect((await run(["sizes-published", fixtureRoot])).exitCode).toBe(0);
		expect(JSON.parse(readFileSync(installArgs, "utf8"))).toContain("--ignore-scripts");
	});

	it("counts a nested and a hoisted copy of one dependency as separate installed bytes", async () => {
		// package -> b, d@1 (hoisted); b -> d@2 (nested under b). All four are installed.
		const result = await run(["sizes-published", fixtureRoot], undefined, {
			"node_modules/@fixture/package/package.json": installedManifest("@fixture/package", 100, {
				"@fixture/b": "^1.0.0",
				"@fixture/d": "^1.0.0",
			}),
			"node_modules/@fixture/b/package.json": installedManifest("@fixture/b", 10, {
				"@fixture/d": "^2.0.0",
			}),
			"node_modules/@fixture/b/node_modules/@fixture/d/package.json": installedManifest(
				"@fixture/d",
				2,
			),
			"node_modules/@fixture/d/package.json": installedManifest("@fixture/d", 1),
		});
		expect(result.stderr).toBe("");
		expect(entry(parseJsonText(result.stdout), "@fixture/package").footprint).toBe(113);
	});
});

describe("compare", () => {
	it("reports a new consumer bundle and the runtime footprint change", async () => {
		const base = join(testRoot, "base.json");
		const head = join(testRoot, "head.json");
		writeFileSync(
			base,
			JSON.stringify({
				"@x/core": {
					entries: { ".": 1024 },
					consumers: {},
					tarball: 1,
					unpacked: 2048,
					footprint: 2048,
				},
			}),
		);
		writeFileSync(
			head,
			JSON.stringify({
				"@x/core": {
					entries: { ".": 1024 },
					consumers: { cli: 512 },
					tarball: 1,
					unpacked: 2048,
					footprint: 4096,
				},
			}),
		);
		const result = await run(["compare", base, head]);
		expect(result.exitCode).toBe(0);
		const table = result.stdout;
		expect(table).toContain("### Consumer bundles (minified + gzip)");
		expect(table).toContain("| `@x/core` cli | — | 0.50 KB | new |");
		expect(table).toContain(
			"| `@x/core` | 0.00 KB | 2.00 KB | ±0 | 4.00 KB | +2.00 KB (+100.0%) |",
		);
	});
});
