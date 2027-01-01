import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/test/support/bounded-process.ts";
import type { ReportArea } from "./perf-report.ts";

const testRoot = join(tmpdir(), `package-size-report-${process.pid}`);
const reportScript = join(import.meta.dirname, "package-size-report.mjs");

function writePackage(
	root: string,
	dir: string,
	manifest: {
		name: string;
		exports?: Record<string, { bun?: string; import: string }>;
		bin?: string;
		peerDependencies?: Record<string, string>;
	},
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
		`export class Crust { flags() { return this; } provide() { return this; } action() { return this; } async execute() {} }
export const defineFlag = (name, spec) => ({ name, ...spec });
export const defineContext = () => ({ setup: (setup) => setup });
export class CrustError extends Error { hint = ${padding}; }
`,
	);
	writeFileSync(
		join(pkgDir, "dist", "tooling.js"),
		`export const buildCommandDocumentation = () => ${padding};\n`,
	);
}

// Give each export the same implementation on both sides of a move.
function writeLibrary(root: string, name: string, entries: Record<string, string>) {
	const pkgDir = writePackage(root, name.replace("@crustjs/", ""), {
		name,
		...(name === "@crustjs/extensions" && { peerDependencies: { "@crustjs/core": "*" } }),
		...((name === "@crustjs/crust" || name === "@crustjs/cli") && { bin: "./cli.js" }),
		exports: Object.fromEntries(
			Object.keys(entries).map((path, i) => [path, { import: `./dist/${i}.js` }]),
		),
	});
	Object.values(entries).forEach((symbols, i) => {
		const source = symbols
			.split(" ")
			.map((symbol) => `export const ${symbol} = () => "${symbol}";`);
		writeFileSync(join(pkgDir, "dist", `${i}.js`), source.join("\n"));
	});
}

async function compare(base: string, head: string): Promise<ReportArea> {
	const result = await runBoundedProcess("bun", [reportScript, "compare", base, head], {
		timeout: 8000,
	});
	expect(result.stderr).toBe("");
	expect(result.exitCode).toBe(0);
	const area: ReportArea = JSON.parse(result.stdout);
	return area;
}

beforeEach(() => rmSync(testRoot, { recursive: true, force: true }));

afterEach(reapBoundedProcesses);

afterAll(() => rmSync(testRoot, { recursive: true, force: true }));

describe("compare", () => {
	it("matches migrated entries and consumers, including the split harness and layout imports", async () => {
		const [base, head] = [join(testRoot, "base"), join(testRoot, "head")];
		// The package move predates direct command definitions. Keep the API fixed
		// on both sides so this comparison only measures the import paths.
		const framework = {
			".": "Crust CrustError defineFlag defineContext execute",
			"./tooling": "buildCommandDocumentation",
			"./completion": "completion",
			"./config": "defineConfig",
			"./env": "defineEnv",
			"./extensions": "help version telemetry",
			"./extensions/prompts": "prompts",
			"./man": "man",
			"./openapi": "defineApi",
			"./skills": "skills writeSkills",
			"./testing": "captureExecute",
			"./testing/interactive": "runInteractive",
		};
		const harness = "createPromptIO encodeKey renderPrompt";
		const cli = { ".": "build", "./metadata": "NODE_BINARY_BACKEND" };
		writeLibrary(base, "@crustjs/core", {
			".": framework["."],
			"./tooling": framework["./tooling"],
		});
		for (const name of ["completion", "config", "env", "man", "openapi", "skills"] as const) {
			writeLibrary(base, `@crustjs/${name}`, { ".": framework[`./${name}`] });
		}
		writeLibrary(base, "@crustjs/extensions", {
			".": framework["./extensions"],
			"./prompts": framework["./extensions/prompts"],
		});
		writeLibrary(base, "@crustjs/testing", {
			".": "captureExecute",
			"./interactive": `runInteractive ${harness}`,
		});
		writeLibrary(base, "@crustjs/crust", cli);
		writeLibrary(base, "@crustjs/style", { ".": "stringWidth" });
		writeLibrary(head, "crustjs", framework);
		writeLibrary(head, "@crustjs/cli", cli);
		writeLibrary(head, "@crustjs/style", { ".": "style" });
		writeLibrary(head, "@crustjs/format", { ".": "stringWidth" });
		writeLibrary(head, "@crustjs/prompts", { "./testing": harness });

		const { rows } = await compare(base, head);
		const consumers = rows.filter(({ name }) => name.endsWith(" fixture"));
		for (const name of [
			...Object.keys(framework).map((path) => `crustjs${path.slice(1)}`),
			"@crustjs/cli",
			"@crustjs/cli/metadata",
			"@crustjs/format",
			"@crustjs/prompts/testing",
		]) {
			const entry = rows.find((row) => row.name === `\`${name}\``);
			expect(entry?.pr, name).toBeTypeOf("number");
			const split = name === "@crustjs/format" || name === "@crustjs/prompts/testing";
			expect(entry?.base !== undefined, name).toBe(!split);
			expect(
				consumers.some((row) => row.name.startsWith(`\`${name}\` `)),
				name,
			).toBe(true);
		}
		expect(consumers.map((row) => row.name)).toEqual(
			expect.arrayContaining([
				"`crustjs/completion` shell fixture",
				"`crustjs/completion` shell with app fixture",
				"`crustjs/config` one-setting fixture",
				"`crustjs/config` one-setting with app fixture",
				"`crustjs/extensions` telemetry fixture",
				"`crustjs/extensions` telemetry with app fixture",
				"`crustjs/skills` skills fixture",
				"`crustjs/skills` skills with app fixture",
				"`crustjs/testing` capture with app fixture",
				"`crustjs/testing/interactive` run-interactive with app fixture",
				"`crustjs/skills` writeSkills with app fixture",
			]),
		);
		for (const row of consumers) {
			expect(row.base, row.name).toBe(row.pr);
		}
		expect(rows.every((row) => row.pr !== undefined)).toBe(true);
	});

	it("bundles app fixtures across the command API change using each checkout's exports", async () => {
		const [base, head] = [join(testRoot, "base"), join(testRoot, "head")];
		const common = {
			"./completion": "completion",
			"./config": "defineConfig",
			"./extensions": "help version telemetry",
			"./skills": "skills writeSkills",
			"./testing": "captureExecute",
			"./testing/interactive": "runInteractive",
		};
		writeLibrary(base, "crustjs", {
			...common,
			".": "Crust CrustError defineFlag defineContext execute",
		});
		writeLibrary(head, "crustjs", {
			...common,
			"./config": "defineConfig configFlags",
			".": "defineCommand CrustError defineFlag defineContext execute",
		});

		const { rows } = await compare(base, head);
		for (const name of [
			"cli",
			"context",
			"help-version",
			"shell with app",
			"one-setting with app",
			"telemetry with app",
			"skills with app",
			"capture with app",
			"run-interactive with app",
			"writeSkills with app",
		]) {
			expect(
				rows.find((row) => row.name.endsWith(` ${name} fixture`)),
				name,
			).toMatchObject({
				base: expect.any(Number),
				pr: expect.any(Number),
			});
		}
	});

	it("follows the prompt harness even when it moves before the framework", async () => {
		const [base, head] = [join(testRoot, "base"), join(testRoot, "head")];
		const harness = "createPromptIO encodeKey renderPrompt";
		writeFakeCore(base, 1);
		writeFakeCore(head, 1);
		writeLibrary(base, "@crustjs/testing", { "./interactive": `runInteractive ${harness}` });
		writeLibrary(head, "@crustjs/testing", { "./interactive": "runInteractive" });
		writeLibrary(head, "@crustjs/prompts", { "./testing": harness });

		const { rows } = await compare(base, head);
		const sized = expect.any(Number);
		expect(rows).toContainEqual(
			expect.objectContaining({
				name: "`@crustjs/prompts/testing` prompt-io fixture",
				base: sized,
				pr: sized,
			}),
		);
	});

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

		const area = await compare(base, head);
		const sized = expect.any(Number);
		expect(area).toMatchObject({
			title: "Bundle size",
			rows: [
				{ name: "`@crustjs/core`", base: sized, pr: sized },
				{ name: "`@crustjs/core/tooling`", base: sized, pr: sized },
				{ name: "`@fixture/gone`", base: sized },
				{ name: "`@crustjs/core` cli fixture", base: sized, pr: sized },
				{ name: "`@crustjs/core` context fixture", base: sized, pr: sized },
				{ name: "`@crustjs/core` error-only fixture", base: sized, pr: sized },
				{ name: "`@crustjs/core` tooling-docs fixture", base: sized, pr: sized },
			],
		});
		expect(area.rows[2]).not.toHaveProperty("pr");
		// Only CrustError and the tooling helper retain the head's padding.
		expect(
			area.rows
				.filter(({ base: before = 0, pr = 0 }) => pr > before + 1000)
				.map(({ name }) => name),
		).toEqual([
			"`@crustjs/core`",
			"`@crustjs/core/tooling`",
			"`@crustjs/core` error-only fixture",
			"`@crustjs/core` tooling-docs fixture",
		]);
	});
});
