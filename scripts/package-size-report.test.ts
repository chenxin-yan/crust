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

// Fake npm: `pack` names the published version, and `install` lays out that package's manifest.
const fakeNpm = `#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
if (args[0] === "pack") {
	if (process.env.FAKE_NPM_ERROR) {
		console.log(JSON.stringify({ error: { code: process.env.FAKE_NPM_ERROR } }));
		process.exit(1);
	}
	console.log(JSON.stringify([{ version: "1.0.0" }]));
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
	mkdirSync(join("node_modules", name), { recursive: true });
	writeFileSync(join("node_modules", name, "package.json"), JSON.stringify({ name, version, exports: {} }));
}
`;

// The package.json fields the report reads.
type Manifest = {
	name: string;
	exports?: Record<string, { import: string }>;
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

function run(cmd: Array<string>, errorCode?: string) {
	const env: NodeJS.ProcessEnv = {
		...process.env,
		PATH: `${fakeBin}:${process.env.PATH}`,
		NPM_ARGS_FILE: installArgs,
	};
	if (errorCode) {
		env.FAKE_NPM_ERROR = errorCode;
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
});

describe("compare", () => {
	it("prints a row for each entry point and fixture either has, with the sizes each measured", async () => {
		const base = join(testRoot, "base.json");
		const head = join(testRoot, "head.json");
		writeFileSync(
			base,
			JSON.stringify({ "@x/core": { entries: { ".": 1024, "./gone": 300 }, consumers: {} } }),
		);
		writeFileSync(
			head,
			JSON.stringify({
				"@x/core": { entries: { ".": 2048, "./tooling": 100 }, consumers: { cli: 512 } },
			}),
		);
		const area = await runJson(["compare", base, head]);
		expect(area).toMatchObject({
			title: "Bundle size",
			rows: [
				{ name: "`@x/core`", unit: "bytes", base: 1024, pr: 2048 },
				{ name: "`@x/core/gone`", unit: "bytes", base: 300 },
				{ name: "`@x/core/tooling`", unit: "bytes", pr: 100 },
				{ name: "`@x/core` cli fixture", unit: "bytes", pr: 512 },
			],
		});
	});
});
