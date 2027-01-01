import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../packages/crust/test/support/bounded-process.ts";
import type { ReportArea } from "./perf-report.ts";
import {
	comparisonArea,
	generateConsumerSource,
	generateKeyConsumerSource,
	generateScopedConsumerSource,
	parseCheckSeconds,
	parseExtendedDiagnostics,
} from "./type-perf-report.ts";
import type { TypePerfReport } from "./type-perf-report.ts";

type Measured = number | { error: string };
const report = (
	small: Measured,
	large: Measured,
	stress: Measured,
	wide: Measured = 1000,
	[check200, check400] = [1, 2],
): TypePerfReport => ({
	typescriptVersion: "7.0.2",
	instantiations: {
		10: small,
		100: large,
		200: stress,
		400: typeof stress === "number" ? stress * 2 : stress,
		"50 in one .add()": wide,
		"60 Contexts in one call": 1000,
		"60 Extensions in one call": 1000,
		"100 commands, run() each": 20_000,
		"200 commands, run() each": 40_000,
		"100 scoped commands": 20_000,
		"200 scoped commands": 40_000,
		"400 commands with prompts": 80_000,
		"400 commands with prompts and other imports": 80_000,
		"400 commands with unused key imports": 80_000,
		OpenAPI: 30_000,
	},
	checkSeconds: {
		200: check200,
		400: check400,
		"100 scoped commands": 0.5,
		"200 scoped commands": 1.5,
	},
});

const repoRoot = resolve(import.meta.dirname, "..");
const script = join(repoRoot, "scripts/type-perf-report.ts");

// Below the 60s measurement test timeout; afterEach reaps shorter tests' children.
function compare(base: string, head: string) {
	return runBoundedProcess("bun", [script, "compare", base, head], {
		cwd: repoRoot,
		timeout: 55_000,
	});
}

function declareCore(root: string, declarations: string) {
	const core = join(root, "packages/crustjs");
	mkdirSync(core, { recursive: true });
	symlinkSync(join(repoRoot, "packages/crustjs/dist"), join(core, "dist"), "dir");
	writeFileSync(
		join(core, "package.json"),
		JSON.stringify({ name: "crustjs", types: "index.d.ts" }),
	);
	writeFileSync(join(core, "index.d.ts"), declarations);
}

afterEach(reapBoundedProcesses);

describe("type performance report", () => {
	it("reads the instantiation count and check time from extended diagnostics", () => {
		expect(parseExtendedDiagnostics("Instantiations: 282284")).toBe(282_284);
		expect(() => parseExtendedDiagnostics("Types: 93419")).toThrow("Missing instantiations");
		expect(parseCheckSeconds("Check time:       1.647s")).toBe(1.647);
		expect(() => parseCheckSeconds("Bind time: 0.1s")).toThrow("Missing check time");
	});

	it("declares one record-form flag per .flags() call", () => {
		const source = generateConsumerSource(10, false, true, true);
		expect(source).toContain(
			'.flags({ "command-0-verbose": { type: "boolean", short: "v", aliases: ["verbose-0"] } })',
		);
		expect(source).toContain(
			'const contextFlag0 = defineFlag({ type: "string", aliases: ["ctx-0-token"] });',
		);
		expect(source).toContain(
			'defineContext("context-0").flags({ "context-0-token": contextFlag0 })',
		);
	});

	it("exercises typed run()/at() and adds commands one call at a time unless wide", () => {
		const chained = generateConsumerSource(10);
		expect(chained.match(/^void run\(app, \[/gm)).toHaveLength(5);
		expect(chained).toContain(
			'void run(app, ["command-8"], { args: { "source-8": "src" }, flags: { "command-8-force": true } });',
		);
		expect(chained).toContain('void at(app, ["cmd-0", "n-0"]);');
		expect(chained).toContain("\t.add(command0)\n\t.add(command1)\n");
		expect(chained).toContain('defineCommand("type-perf-consumer",');
		expect(chained).toContain('defineCommand("nested-0", { aliases: ["n-0"] }).use(context0)');
		expect(chained).not.toContain("(command) =>");

		const recipes = generateConsumerSource(10, false, false, false, "recipes");
		expect(recipes).toContain('new Crust("type-perf-consumer",');
		expect(recipes).toContain(
			'defineCommand("nested-0", { aliases: ["n-0"] }, (command) => command.use(context0)',
		);
		expect(recipes.match(/^void run\(app, \[/gm)).toHaveLength(5);
		expect(recipes).toContain('void at(app, ["cmd-0", "n-0"]);');

		const each = generateConsumerSource(10, false, false, false, "direct", 10);
		expect(new Set(each.match(/^void run\(app, \["command-\d+"\]/gm))).toHaveLength(10);

		const legacy = generateConsumerSource(10, false, false, false, "methods");
		expect(legacy.match(/^void app\.run\(\[/gm)).toHaveLength(5);
		expect(legacy).toContain('void app.at(["cmd-0", "n-0"]);');
		expect(legacy).not.toContain("import { at,");

		const wide = generateConsumerSource(50, true);
		const commands = Array.from({ length: 50 }, (_, index) => `command${index}`).join(", ");
		expect(wide).toContain(`\t.add(${commands})\n`);
		expect(wide).not.toContain("\t.add(command0)\n");
	});

	it("passes 60 Contexts in one call to .provide(), a command's .use(), and an extended Extension", () => {
		expect(generateConsumerSource(10)).not.toContain("wide");
		const source = generateConsumerSource(10, false, true);
		const factories = Array.from({ length: 60 }, (_, index) => `wide${index}`);
		const instances = factories.map((factory) => `${factory}()`).join(", ");
		expect(source).toContain(`defineCommand("wide-command").use(${factories.join(", ")})`);
		expect(source).toContain(`.provide(${instances});\n`);
		expect(source).toContain(`\t.provide(${instances})\n\t.add(wideCommand)\n`);
		expect(source).toContain(
			'defineCommand("type-perf-wide").extend(wideExtension).use(wideExtension)',
		);
	});

	it("passes 60 Extensions with flags, Contexts and commands to one .extend() call", () => {
		const source = generateConsumerSource(10, false, false, true);
		const extensions = Array.from({ length: 60 }, (_, index) => `wideExtension${index}`);
		expect(source).toContain(
			`defineCommand("type-perf-wide-extensions").extend(${extensions.join(", ")}).use(wideExtension59)`,
		);
		expect(source).toContain(
			'const wideExtension59 = defineExtension("type-perf-wide-extension-59").globalFlags({ "wide-extension-59": { type: "boolean" } }).provide(defineContext("wide-extension-59").setup(() => 59)()).add(defineCommand("wide-extension-command-59"));',
		);
		expect(source).not.toContain("wide59");
	});

	it.each([100, 200] as const)(
		"checks %i nested leaves with scoped defaults and local overrides",
		(size) => {
			const source = generateScopedConsumerSource(size);
			expect(source.match(/\.extend\(policy\d+\)/g)).toHaveLength(size / 10);
			expect(source.match(/\.use\(policy\d+\)/g)).toHaveLength(size);
			expect(source.match(/\.defaults\(/g)).toHaveLength(size / 10 + 1);
			expect(source).toContain('.provide(client.of({ url: "https://local.example.com" }))');
			expect(source).toContain(".extend(audit)");
			expect(source).toContain(".preRun(async ({ ctx, flags })");
			expect(source).toContain('void run(app, ["group-0", "command-0"]');
			expect(source).toContain(`void run(app, ["group-${size / 10 - 1}", "command-${size - 1}"]`);
		},
	);

	it("checks prompt flags against one root Extension and imports unrelated keys without owners", () => {
		const prompts = generateKeyConsumerSource(10, "prompts");
		const mixed = generateKeyConsumerSource(10, "mixed");
		const unused = generateKeyConsumerSource(10, "unused");
		for (const source of [prompts, mixed]) {
			expect(source.match(/prompt: "Where\?"/g)).toHaveLength(10);
			expect(source).toContain('defineCommand("deploy").extend(prompts())\n\t.add(command0)');
			expect(source).toContain(".add(command9)");
			expect(source).toContain("void execute(app);");
		}
		for (const source of [mixed, unused]) {
			expect(source).toContain('import type { Completer } from "crustjs/completion";');
			expect(source).toContain('import type { SettingKey } from "crustjs/config";');
		}
		expect(prompts).not.toContain("import type");
		expect(unused).toContain('import type { prompts } from "crustjs/extensions/prompts";');
		expect(unused).not.toMatch(/prompt:|\.extend\(/);
		expect(unused.match(/\.flags\(/g)).toHaveLength(10);
	});

	it("measures each checkout with the harness compiler, and a base that cannot compile only as an error", async () => {
		const root = mkdtempSync(join(tmpdir(), "crust-type-perf-test-"));
		try {
			// A checkout with this repository's built core, and one whose core declares nothing.
			const built = join(root, "built");
			mkdirSync(join(built, "packages"), { recursive: true });
			symlinkSync(join(repoRoot, "packages/crustjs"), join(built, "packages/crustjs"), "dir");
			symlinkSync(join(repoRoot, "packages/utils"), join(built, "packages/utils"), "dir");
			const broken = join(root, "broken");
			declareCore(broken, "export {};\n");

			const result = await compare(broken, built);
			expect(result.stderr).toBe("");
			expect(result.exitCode).toBe(0);
			const area: ReportArea = JSON.parse(result.stdout);
			const counted = expect.any(Number);
			expect(area).toEqual({
				title: "Type checking",
				notes: [
					expect.stringContaining("TypeScript "),
					"Failed to compile on base: `10` (TS2305), `100` (TS2305), `200` (TS2305), `400` (TS2305), `50 in one .add()` (TS2305), `60 Contexts in one call` (TS2305), `60 Extensions in one call` (TS2305), `100 commands, run() each` (TS2305), `200 commands, run() each` (TS2305), `100 scoped commands` (TS2305), `200 scoped commands` (TS2305), `400 commands with prompts` (TS2305), `400 commands with prompts and other imports` (TS2305), `400 commands with unused key imports` (TS2305), `OpenAPI` (TS2305).",
				],
				rows: [
					{ name: "Instantiations · 10 commands", unit: "count", pr: counted },
					{ name: "Instantiations · 100 commands", unit: "count", pr: counted },
					{ name: "Instantiations · 200 commands", unit: "count", pr: counted },
					{ name: "Instantiations · 400 commands", unit: "count", pr: counted },
					{ name: "Instantiations · 50 in one .add()", unit: "count", pr: counted },
					{ name: "Instantiations · 60 Contexts in one call", unit: "count", pr: counted },
					{ name: "Instantiations · 60 Extensions in one call", unit: "count", pr: counted },
					{ name: "Instantiations · 100 commands, run() each", unit: "count", pr: counted },
					{ name: "Instantiations · 200 commands, run() each", unit: "count", pr: counted },
					{ name: "Instantiations · 100 scoped commands", unit: "count", pr: counted },
					{ name: "Instantiations · 200 scoped commands", unit: "count", pr: counted },
					{ name: "Instantiations · 400 commands with prompts", unit: "count", pr: counted },
					{
						name: "Instantiations · 400 commands with prompts and other imports",
						unit: "count",
						pr: counted,
					},
					{
						name: "Instantiations · 400 commands with unused key imports",
						unit: "count",
						pr: counted,
					},
					{ name: "Instantiations · OpenAPI", unit: "count", pr: counted },
					{ name: "Check time · 400 ÷ 200 commands", unit: "ratio", pr: counted },
					{ name: "Check time · 200 ÷ 100 scoped commands", unit: "ratio", pr: counted },
				],
			});
			let previous = 0;
			for (const { name, pr = 0 } of area.rows.slice(0, 4)) {
				expect(pr, name).toBeGreaterThan(previous);
				previous = pr;
			}
			// Twice the commands, Contexts and calls: about 2.3 times the work, and 2.8 when checking a
			// path costs an instantiation per command.
			const [run100 = 0, run200 = Infinity] = area.rows
				.filter(({ name }) => name.endsWith("run() each"))
				.map(({ pr }) => pr);
			expect(run200 / run100).toBeLessThan(2.5);

			// A head that cannot compile is no measurement.
			const failed = await compare(built, broken);
			expect(failed.exitCode).toBe(1);
			expect(failed.stderr).toContain("has no exported member");
			expect(failed.stdout).toBe("");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}, 60_000);

	it("measures a methods-only Core as the base but rejects it as the head", async () => {
		const legacy = mkdtempSync(join(tmpdir(), "crust-type-perf-legacy-"));
		try {
			declareCore(
				legacy,
				`import type { AnyCommandDefinition } from "./dist/index.js";
				export { defineContext, defineExtension, defineFlag } from "./dist/index.js";
				type Recipe = (command: Child) => Child;
				declare class Child extends Crust {
					args(spec: unknown): this;
					use(...contexts: unknown[]): this;
				}
				export declare function defineCommand(name: string, recipe: Recipe): AnyCommandDefinition;
				export declare function defineCommand(name: string, options: unknown, recipe: Recipe): AnyCommandDefinition;
				export declare class Crust {
					constructor(name: string, options?: unknown);
					command(name: string, recipe: Recipe): this;
					execute(): Promise<void>;
					flags(flags: unknown): this;
					provide(...contexts: unknown[]): this;
					extend(...extensions: unknown[]): this;
					add(...commands: unknown[]): this;
					action(handler: (context: Record<"ctx" | "flags" | "args", Record<string, unknown>> & {stdout(text: string): void}) => void): this;
					run(path: string[], input: unknown): void;
					at(path: string[]): void;
				}`,
			);
			// cliFixture reads the runtime exports to choose the legacy command syntax.
			const core = join(legacy, "packages/crustjs");
			writeFileSync(join(core, "index.js"), "export class Crust {}");
			mkdirSync(join(core, "extensions"));
			writeFileSync(
				join(core, "extensions/prompts.d.ts"),
				"export declare function prompts(): unknown;",
			);
			writeFileSync(join(core, "completion.d.ts"), "export type Completer = unknown;");
			writeFileSync(join(core, "config.d.ts"), "export type SettingKey = unknown;");
			writeFileSync(join(core, "openapi.js"), "export function defineApi() {}");
			writeFileSync(
				join(core, "openapi.d.ts"),
				"export declare function defineApi(options: unknown): { extension: unknown; commands: unknown[] };",
			);
			const result = await compare(legacy, repoRoot);
			expect(result.stderr).toBe("");
			expect(result.exitCode).toBe(0);
			const area: ReportArea = JSON.parse(result.stdout);
			expect(area.notes).toEqual([
				expect.any(String),
				expect.stringContaining("Base uses `app.run()` and `app.at()`"),
				"Failed to compile on base: `100 scoped commands` (TS2305), `200 scoped commands` (TS2305).",
			]);
			expect(area.rows.map(({ name }) => name)).toContain(
				"Instantiations · OpenAPI · `api.commands` → `api.command(app)`",
			);
			for (const row of area.rows) {
				expect(row.base, row.name).toBeTypeOf(row.name.includes("scoped") ? "undefined" : "number");
			}

			const failed = await compare(legacy, legacy);
			expect(failed.exitCode).toBe(1);
			expect(failed.stderr).toContain("has no exported member 'run'");
			expect(failed.stdout).toBe("");
		} finally {
			rmSync(legacy, { recursive: true, force: true });
		}
	}, 60_000);

	it("leaves the base out of a fixture it cannot compile and rejects a failing PR merge", () => {
		const area = comparisonArea(
			report(10_000, 50_000, { error: "TS2590" }, { error: "TS2589" }),
			report(11_000, 60_000, 120_000, 2000),
		);
		expect(area.rows.slice(0, 5)).toEqual([
			{ name: "Instantiations · 10 commands", unit: "count", base: 10_000, pr: 11_000 },
			{ name: "Instantiations · 100 commands", unit: "count", base: 50_000, pr: 60_000 },
			{ name: "Instantiations · 200 commands", unit: "count", pr: 120_000 },
			{ name: "Instantiations · 400 commands", unit: "count", pr: 240_000 },
			{ name: "Instantiations · 50 in one .add()", unit: "count", pr: 2000 },
		]);
		expect(area.notes?.[1]).toBe(
			"Failed to compile on base: `200` (TS2590), `400` (TS2590), `50 in one .add()` (TS2589).",
		);
		expect(() =>
			comparisonArea(
				report(10_000, 50_000, 100_000),
				report(10_000, 50_000, 100_000, { error: "TS2589" }),
			),
		).toThrow("PR merge fixture 50 in one .add() failed to compile: TS2589");
	});

	it("compares check-time scaling separately for ordinary and scoped commands", () => {
		const base = report(10_000, 50_000, 100_000, 1000, [1, 2.3]);
		const head = report(10_000, 50_000, 100_000, 1000, [2, 5.5]);
		head.checkSeconds["200 scoped commands"] = 1;
		expect(comparisonArea(base, head).rows.slice(-2)).toEqual([
			{ name: "Check time · 400 ÷ 200 commands", unit: "ratio", base: 2.3, pr: 2.75 },
			{ name: "Check time · 200 ÷ 100 scoped commands", unit: "ratio", base: 3, pr: 2 },
		]);
		base.instantiations["200 scoped commands"] = { error: "TS2590" };
		delete base.checkSeconds["200 scoped commands"];
		expect(comparisonArea(base, head).rows.slice(-2)).toEqual([
			{ name: "Check time · 400 ÷ 200 commands", unit: "ratio", base: 2.3, pr: 2.75 },
			{ name: "Check time · 200 ÷ 100 scoped commands", unit: "ratio", pr: 2 },
		]);
	});

	it("rejects comparisons made with different compiler versions", () => {
		const head = report(10_000, 50_000, 100_000);
		head.typescriptVersion = "7.1.0";
		expect(() => comparisonArea(report(10_000, 50_000, 100_000), head)).toThrow(
			"TypeScript versions differ",
		);
	});
});
