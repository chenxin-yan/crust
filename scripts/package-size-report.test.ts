import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/tests/bounded-process.ts";

const testRoot = join(tmpdir(), `package-size-report-${process.pid}`);
const reportScript = join(import.meta.dirname, "package-size-report.mjs");

function writePackage(
	root: string,
	dir: string,
	manifest: { name: string; exports?: Record<string, { bun?: string; import: string }> },
) {
	const pkgDir = join(root, "packages", dir);
	mkdirSync(join(pkgDir, "dist"), { recursive: true });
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

beforeEach(() => rmSync(testRoot, { recursive: true, force: true }));

afterEach(reapBoundedProcesses);

afterAll(() => rmSync(testRoot, { recursive: true, force: true }));

describe("compare", () => {
	it("bundles each checkout's own artifacts and lists every entry point and fixture either has", async () => {
		const [base, head] = [join(testRoot, "base"), join(testRoot, "head")];
		writeFakeCore(base, 1);
		writeFakeCore(head, 2000);
		// An entry point the head no longer has.
		const gone = writePackage(base, "gone", {
			name: "@fixture/gone",
			exports: { ".": { bun: "./dist/bun.js", import: "./dist/index.js" } },
		});
		// Only the entry a Bun consumer resolves can be bundled.
		writeFileSync(join(gone, "dist", "bun.js"), "export const gone = 1;\n");

		const result = await runBoundedProcess("bun", [reportScript, "compare", base, head], {
			timeout: 8000,
		});
		expect(result.stderr).toBe("");
		expect(result.exitCode).toBe(0);
		const area: unknown = JSON.parse(result.stdout);
		const sized = expect.any(Number);
		expect(area).toMatchObject({
			title: "Bundle size",
			rows: [
				{ name: "`@crustjs/core`", base: sized, pr: sized },
				{ name: "`@crustjs/core/tooling`", base: sized, pr: sized },
				{ name: "`@fixture/gone`", base: sized },
				{ name: "`@crustjs/core` cli fixture", base: sized, pr: sized },
				{ name: "`@crustjs/core` error-only fixture", base: sized, pr: sized },
				{ name: "`@crustjs/core` tooling-docs fixture", base: sized, pr: sized },
			],
		});
		// Five rows have both sizes, the one only the base has does not; the head's padding is
		// in the head's bundles alone.
		const grew = result.stdout.match(/"base": (\d+),\s+"pr": (\d+)/g) ?? [];
		expect(grew).toHaveLength(5);
		expect(
			grew.filter((sizes) => {
				const [before = 0, after = 0] = (sizes.match(/\d+/g) ?? []).map(Number);
				return after > before + 1000;
			}),
		).toHaveLength(4);
	});
});
