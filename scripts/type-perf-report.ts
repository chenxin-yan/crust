import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { cliFixture } from "./cli-fixture.mjs";
import type { Measurement, ReportArea } from "./perf-report.ts";

const fixtures = [
	{ name: "10", size: 10, wideAdd: false, wideContexts: false, wideExtensions: false },
	{ name: "100", size: 100, wideAdd: false, wideContexts: false, wideExtensions: false },
	{ name: "200", size: 200, wideAdd: false, wideContexts: false, wideExtensions: false },
	{ name: "400", size: 400, wideAdd: false, wideContexts: false, wideExtensions: false },
	// Core used to hit TS2589 at ~44 definitions in one `.add(...)` call.
	{ name: "50 in one .add()", size: 50, wideAdd: true, wideContexts: false, wideExtensions: false },
	// Core used to hit TS2589 at ~46 Contexts in one `.provide()`, `.extend()` or `.use()` call.
	{
		name: "60 Contexts in one call",
		size: 10,
		wideAdd: false,
		wideContexts: true,
		wideExtensions: false,
	},
	// Core used to hit TS2589 at ~45 Extensions in one `.extend()` call.
	{
		name: "60 Extensions in one call",
		size: 10,
		wideAdd: false,
		wideContexts: false,
		wideExtensions: true,
	},
	// Checking one path used to cost an instantiation per command, so a call for each was quadratic.
	{ name: "100 commands, run() each", size: 100, runEach: true },
	{ name: "200 commands, run() each", size: 200, runEach: true },
	{ name: "100 scoped commands", size: 100, scoped: true },
	{ name: "200 scoped commands", size: 200, scoped: true },
	// Isolate the cost of using a definition key from just importing its declaration.
	{ name: "400 commands with prompts", size: 400, keys: "prompts" },
	{ name: "400 commands with prompts and metadata", size: 400, keys: "mixed" },
	{ name: "400 commands with unused key imports", size: 400, keys: "unused" },
	{ name: "OpenAPI" },
] as const;
type FixtureName = (typeof fixtures)[number]["name"];

type Syntax = "direct" | "recipes" | "methods";

export interface TypePerfReport {
	syntax?: Syntax;
	legacyOpenApi?: boolean;
	typescriptVersion: string;
	/** Of every fixture; `error` is the first TypeScript error code of one the base could not compile. */
	instantiations: Partial<Record<FixtureName, number | { error: string }>>;
	/** Check time in seconds of each fixture that compiled. */
	checkSeconds: Partial<Record<FixtureName, number>>;
}

// A cost that grows quadratically with commands can keep instantiations flat (e.g. relating
// every inferred builder to a structural constraint), so the report also compares how check
// time scales. Absolute times vary by runner; ratios within one run mostly cancel that.
const scalingFixtures = [
	{ small: "200", large: "400", label: "400 ÷ 200 commands" },
	{
		small: "100 scoped commands",
		large: "200 scoped commands",
		label: "200 ÷ 100 scoped commands",
	},
] as const;
// The 400/200 ratio moved about ±3% locally (tsc 7.0.2). A quadratic builder regression moved
// the ratio from 2.3× to 3.1× (+34%) while instantiations stayed within 0.1%, which is why
// `perf-report.ts` counts a rise of 20% as a change. Four same-checkout comparisons of
// the scoped pair varied by at most 6% locally (tsc 7.1.2).

export function parseExtendedDiagnostics(output: string): number {
	const value = output.match(/^Instantiations:\s+(\d+)$/m)?.[1];
	if (value === undefined) {
		throw new Error("Missing instantiations in TypeScript extended diagnostics");
	}
	return Number(value);
}

export function parseCheckSeconds(output: string): number {
	const value = output.match(/^Check time:\s+([\d.]+)s$/m)?.[1];
	if (value === undefined) {
		throw new Error("Missing check time in TypeScript extended diagnostics");
	}
	return Number(value);
}

/** The area `perf-report.ts` renders: each fixture's instantiations, and the check-time scaling. */
export function comparisonArea(base: TypePerfReport, head: TypePerfReport): ReportArea {
	if (base.typescriptVersion !== head.typescriptVersion) {
		throw new Error(
			`TypeScript versions differ: ${base.typescriptVersion} → ${head.typescriptVersion}`,
		);
	}
	const baseFailures: Array<string> = [];
	const rows = fixtures.map(({ name }): Measurement => {
		const before = base.instantiations[name];
		const after = head.instantiations[name];
		if (typeof after !== "number") {
			throw new Error(`PR merge fixture ${name} failed to compile: ${after?.error}`);
		}
		if (typeof before !== "number") {
			baseFailures.push(`\`${name}\` (${before?.error})`);
		}
		return {
			name:
				name === "OpenAPI" && base.legacyOpenApi && typeof before === "number"
					? "Instantiations · OpenAPI · `api.commands` → `api.command(app)`"
					: `Instantiations · ${name}${Number.isNaN(Number(name)) ? "" : " commands"}`,
			unit: "count",
			base: typeof before === "number" ? before : undefined,
			pr: after,
		};
	});
	for (const { small, large, label } of scalingFixtures) {
		const scaling = ({ checkSeconds }: TypePerfReport) => {
			const from = checkSeconds[small];
			const to = checkSeconds[large];
			return from && to ? to / from : undefined;
		};
		const pr = scaling(head);
		if (pr !== undefined) {
			rows.push({ name: `Check time · ${label}`, unit: "ratio", base: scaling(base), pr });
		}
	}
	return {
		title: "Type checking",
		notes: [
			`TypeScript ${head.typescriptVersion} · \`--checkers 1\`. Each ratio compares check time as the command count doubles.`,
			...(base.syntax === "methods"
				? ["Base uses `app.run()` and `app.at()` for the same typed calls."]
				: base.syntax === "recipes"
					? ["Base uses `new Crust()` and command recipes for the same workload."]
					: []),
			...(baseFailures.length === 0
				? []
				: [`Failed to compile on base: ${baseFailures.join(", ")}.`]),
		],
		rows,
	};
}

// Only the base can predate direct definitions. Generate the same consumer
// in its syntax; wrappers would measure the adapter's types as well.
function commandSyntax(syntax: Syntax) {
	const methods = syntax === "methods";
	const direct = syntax === "direct";
	const root = direct ? "defineCommand" : "new Crust";
	const child = (metadata: string, chain = "") =>
		direct
			? `defineCommand(${metadata})${chain}`
			: `defineCommand(${metadata}, (command) => command${chain})`;
	return { methods, direct, root, child };
}

function addCommands(size: number, wideAdd = false) {
	const commands = Array.from({ length: size }, (_, index) => `command${index}`);
	return wideAdd
		? [`\t.add(${commands.join(", ")})`]
		: commands.map((command) => `\t.add(${command})`);
}

const flag = (name: string, fields: string) => `{ "${name}": { ${fields} } }`;

const context = (index: number, setup: string, use?: string) =>
	`defineContext("context-${index}").flags({ "context-${index}-token": contextFlag${index} })${use ? `.use(${use})` : ""}.setup(${setup})`;

const valueContext = (name: string, value: number) =>
	`defineContext("${name}").setup(() => ${value})`;

/**
 * Generate a deterministic downstream app with `size` top-level sibling commands.
 * Each command has three chained flags and two chained args. Context count is
 * max(3, ceil(size / 10)); every tenth command also owns one nested subcommand.
 * The app adds commands one `.add()` at a time, or all in one call when `wideAdd`
 * is set, then makes `calls` literal typed `run(app, path, { args, flags })` calls spread
 * over the commands and one `at(app, path)` call. `wideContexts` adds 60 Contexts passed
 * in one call each to the app's `.provide()`, a command's `.use()`, and an Extension's
 * `.provide()` that a second app `.extend()`s. `wideExtensions` adds 60 Extensions, each with a flag,
 * a provided Context and a command, that another app passes to one `.extend()` call.
 */
export function generateConsumerSource(
	size: number,
	wideAdd = false,
	wideContexts = false,
	wideExtensions = false,
	syntax: Syntax = "direct",
	calls = 5,
): string {
	if (!Number.isInteger(size) || size < 1) {
		throw new Error("size must be a positive integer");
	}
	const contextCount = Math.max(3, Math.ceil(size / 10));
	const { methods, direct, root, child } = commandSyntax(syntax);
	const read = (extension: string) => (direct ? `.use(${extension})` : "");
	const lines = [
		`import { ${methods ? "" : "at, run, "}${direct ? "" : "Crust, "}defineCommand, defineContext, defineExtension, defineFlag } from "crustjs";`,
		"",
	];

	for (let index = 0; index < contextCount; index++) {
		lines.push(
			`const contextFlag${index} = defineFlag({ type: "string", aliases: ["ctx-${index}-token"] });`,
			`const context${index} = ${
				index === 0
					? context(index, `({ flags }) => ({ value: flags["context-${index}-token"] ?? "" })`)
					: context(
							index,
							`async ({ flags, ctx }) => ({ value: (await ctx["context-${index - 1}"]).value + (flags["context-${index}-token"] ?? "") })`,
							`context${index - 1}`,
						)
			};`,
		);
	}
	lines.push("");

	const wide = Array.from({ length: wideContexts ? 60 : 0 }, (_, index) => `wide${index}`);
	const wideInstances = wide.map((name) => `${name}()`).join(", ");
	if (wideContexts) {
		for (const [index, name] of wide.entries()) {
			lines.push(`const ${name} = ${valueContext(`wide-${index}`, index)};`);
		}
		lines.push(
			`const wideCommand = ${child('"wide-command"', `.use(${wide.join(", ")}).action(async ({ ctx }) => { void await ctx["wide-59"]; })`)};`,
			`const wideExtension = defineExtension("type-perf-wide-extension").provide(${wideInstances});`,
			`export const wideApp = ${root}("type-perf-wide").extend(wideExtension)${read("wideExtension")}.action(async ({ ctx }) => { void await ctx["wide-59"]; });`,
			"",
		);
	}

	if (wideExtensions) {
		const extensions = Array.from({ length: 60 }, (_, index) => `wideExtension${index}`);
		for (const [index, name] of extensions.entries()) {
			lines.push(
				`const ${name} = defineExtension("type-perf-wide-extension-${index}").globalFlags(${flag(`wide-extension-${index}`, 'type: "boolean"')}).provide(${valueContext(`wide-extension-${index}`, index)}()).add(${child(`"wide-extension-command-${index}"`)});`,
			);
		}
		lines.push(
			`export const wideExtensionsApp = ${root}("type-perf-wide-extensions").extend(${extensions.join(", ")})${read("wideExtension59")}.action(async ({ ctx, flags }) => { void flags["wide-extension-59"]; void await ctx["wide-extension-59"]; });`,
			"",
		);
	}

	for (let index = 0; index < size; index++) {
		const contextIndex = index % contextCount;
		const chain = [
			`.use(context${contextIndex})`,
			`.flags(${flag(`command-${index}-verbose`, `type: "boolean", short: "v", aliases: ["verbose-${index}"]`)})`,
			`.flags(${flag(`command-${index}-output`, `type: "string", short: "o", aliases: ["output-${index}"]`)})`,
			`.flags(${flag(`command-${index}-force`, `type: "boolean", short: "f", aliases: ["force-${index}"]`)})`,
			`.args({ name: "source-${index}", type: "string", required: true })`,
			`.args({ name: "destination-${index}", type: "string" })`,
		];
		if (index % 10 === 0) {
			const nested = child(
				`"nested-${index}", { aliases: ["n-${index}"] }`,
				`.use(context${contextIndex}).flags(${flag(`nested-${index}-mode`, `type: "string", short: "m", aliases: ["mode-${index}"]`)}).action(async ({ flags, ctx }) => { void flags["nested-${index}-mode"]; void await ctx["context-${contextIndex}"]; })`,
			);
			chain.push(`.add(${nested})`);
		}
		chain.push(
			`.action(async ({ flags, args, ctx }) => { void flags["command-${index}-output"]; void args["source-${index}"]; void await ctx["context-${contextIndex}"]; })`,
		);
		const metadata = `"command-${index}", { aliases: ["cmd-${index}", "c-${index}"] }`;
		lines.push(`const command${index} = ${child(metadata, `\n\t${chain.join("\n\t")}`)};`, "");
	}

	const extensionCommand = child(
		'"extension-command", { aliases: ["ext"] }',
		`.flags(${flag("extension-mode", 'type: "string"')}).action(() => ({ source: "extension" as const }))`,
	);
	lines.push(
		'const extension = defineExtension("type-perf-extension")',
		`\t.flags(${flag("extension-trace", 'type: "boolean"')})`,
		`\t.add(${extensionCommand});`,
		"",
		`export const app = ${root}("type-perf-consumer", { description: "Synthetic type-performance fixture" })`,
		`\t.flags(${flag("root-verbose", 'type: "boolean", short: "v", aliases: ["verbose"]')})`,
		`\t.flags(${flag("root-config", 'type: "string", short: "c", aliases: ["config"]')})`,
		`\t.provide(${Array.from({ length: contextCount }, (_, index) => `context${index}()`).join(", ")})`,
		"\t.extend(extension)",
	);
	if (wideContexts) {
		lines.push(`\t.provide(${wideInstances})`, "\t.add(wideCommand)");
	}
	lines.push(...addCommands(size, wideAdd), "\t.action(() => {});", "");
	for (let call = 0; call < calls; call++) {
		const index = Math.floor((call * size) / calls);
		lines.push(
			`void ${methods ? "app.run(" : "run(app, "}["command-${index}"], { args: { "source-${index}": "src" }, flags: { "command-${index}-force": true } });`,
		);
	}
	lines.push(`void ${methods ? "app.at(" : "at(app, "}["cmd-0", "n-0"]);`, "");
	return lines.join("\n");
}

/** Only the root supplies prompts. Type-only imports add keys without installing their owners. */
export function generateKeyConsumerSource(
	size: number,
	keys: "prompts" | "mixed" | "unused",
	syntax: Syntax = "direct",
): string {
	const { methods, direct, root, child } = commandSyntax(syntax);
	const used = keys !== "unused";
	const mixed = keys === "mixed";
	const lines = [
		`import { ${methods ? "" : "execute, "}${direct ? "" : "Crust, "}defineCommand, defineExtension } from "crustjs";`,
		`import ${used ? "" : "type "}{ prompts } from "crustjs/extensions/prompts";`,
	];
	if (keys !== "prompts") {
		lines.push(
			'import type { Completer } from "crustjs/completion";',
			'import type { SettingKey } from "crustjs/config";',
			'declare module "crustjs" { interface CommandExtras { trace?: boolean; label?: string } }',
		);
	}
	if (mixed) {
		lines.push('const trace = defineExtension("trace").owns({ commands: { trace: true } });');
	}
	const prompt = used ? 'prompt: "Where?", ' : "";
	for (let index = 0; index < size; index++) {
		const meta =
			keys === "prompts"
				? ""
				: `, { description: "Deploy ${index}"${mixed ? ", trace: true" : ""} }`;
		const chain = `.flags({ region${index}: { type: "string", ${prompt}default: "eu" }, dry${index}: { type: "boolean" } }).action(({ flags }) => { void flags.region${index}; })`;
		lines.push(`const command${index} = ${child(`"deploy-${index}"${meta}`, chain)};`);
	}
	const extensions = mixed ? ".extend(prompts(), trace)" : used ? ".extend(prompts())" : "";
	lines.push(
		`const app = ${root}("deploy")${extensions}`,
		...addCommands(size),
		";",
		methods ? "void app.execute();" : "void execute(app);",
	);
	return lines.join("\n");
}

/** Ten leaves per scope. The inherited hook reads the nearest client, including leaf overrides. */
export function generateScopedConsumerSource(size: 100 | 200): string {
	const lines = [
		'import { bindDefaults, defineCommand, defineContext, defineExtension, run } from "crustjs";',
		'const client = defineContext("client").setup(() => ({ url: "https://example.com" }));',
		'const audit = defineExtension("audit")',
		'\t.globalFlags({ region: { type: "string" } })',
		'\t.defaults(ctx => bindDefaults(ctx, { flags: { region: "global" } }))',
		"\t.provide(client()).use(client)",
		"\t.preRun(async ({ ctx, flags }) => { void (await ctx.client).url; void flags.region; });",
	];
	const groupSize = 10;
	const groups = Array.from({ length: size / groupSize }, (_, index) => `group${index}`);
	for (const [index, group] of groups.entries()) {
		lines.push(
			`const policy${index} = defineExtension("policy-${index}")`,
			'\t.globalFlags({ trace: { type: "boolean" } })',
			`\t.defaults(ctx => bindDefaults(ctx, { flags: { region: "region-${index}" } }))`,
			`\t.provide(client.of({ url: "https://${group}.example.com" }));`,
			`const ${group} = defineCommand("group-${index}").extend(policy${index})`,
		);
		for (let leaf = 0; leaf < groupSize; leaf++) {
			const command = index * groupSize + leaf;
			lines.push(`\t.add(defineCommand("command-${command}").use(policy${index})`);
			if (leaf === 0) {
				lines.push('\t\t.provide(client.of({ url: "https://local.example.com" }))');
			}
			lines.push(
				'\t\t.args({ name: "id", type: "string", required: true })',
				'\t\t.action(async ({ ctx, args }) => (await ctx.client).url + "/" + args.id))',
			);
		}
		lines.push(";");
	}
	lines.push(
		`export const app = defineCommand("scoped").extend(audit).add(${groups.join(", ")});`,
		'void run(app, ["group-0", "command-0"], { args: { id: "a" }, flags: { trace: true } });',
		`void run(app, ["group-${groups.length - 1}", "command-${size - 1}"], { args: { id: "b" }, flags: { trace: true } });`,
	);
	return lines.join("\n");
}

function prepareConsumer(fixtureDir: string, root: string): void {
	mkdirSync(join(fixtureDir, "node_modules/@crustjs"), { recursive: true });
	// core's declarations import @crustjs/utils/*; without it they degrade to `any`.
	const framework = existsSync(join(root, "packages/crustjs/package.json")) ? "crustjs" : "core";
	symlinkSync(join(root, "packages", framework), join(fixtureDir, "node_modules/crustjs"), "dir");
	symlinkSync(join(root, "packages/utils"), join(fixtureDir, "node_modules/@crustjs/utils"), "dir");
	writeFileSync(
		join(fixtureDir, "tsconfig.json"),
		`${JSON.stringify(
			{
				compilerOptions: {
					module: "esnext",
					moduleResolution: "bundler",
					target: "esnext",
					strict: true,
					types: [],
					noEmit: true,
					skipLibCheck: true,
				},
				include: ["consumer.ts"],
			},
			null,
			2,
		)}\n`,
	);
}

function run(command: Array<string>, cwd: string): string {
	const result = Bun.spawnSync(command, {
		cwd,
		stdout: "pipe",
		stderr: "pipe",
	});
	if (result.exitCode !== 0) {
		throw new Error(
			`Command failed (${command.join(" ")}):\n${result.stdout.toString()}${result.stderr.toString()}`,
		);
	}
	return result.stdout.toString().trim();
}

/** The fixtures' cost against the built core of the checkout at `rootDir`. */
function measure(rootDir: string, allowCompileErrors: boolean): TypePerfReport {
	const root = resolve(rootDir);
	// Both trees use the harness's compiler, even when their lockfiles differ.
	const tsc = resolve(import.meta.dir, "../node_modules/.bin/tsc");
	const version = run([tsc, "--version"], root).replace(/^Version\s+/, "");
	const instantiations: TypePerfReport["instantiations"] = {};
	const checkSeconds: TypePerfReport["checkSeconds"] = {};
	let syntax: Syntax = "direct";
	let legacyOpenApi = false;
	const fixtureRoot = mkdtempSync(join(tmpdir(), "crust-type-perf-"));
	try {
		prepareConsumer(fixtureRoot, root);
		const consumer = join(fixtureRoot, "consumer.ts");
		// Probe declarations with the same compiler and module resolution as the measured app.
		const supports = (source: string) => {
			writeFileSync(consumer, source);
			return (
				Bun.spawnSync([tsc, "-p", fixtureRoot], { cwd: root, stdout: "pipe", stderr: "pipe" })
					.exitCode === 0
			);
		};
		if (allowCompileErrors) {
			if (supports('import { at, Crust, run } from "crustjs"; void at; void Crust; void run;')) {
				syntax = "recipes";
			} else if (
				supports(
					'import { Crust } from "crustjs"; const app = new Crust("probe"); void app.at; void app.run;',
				)
			) {
				syntax = "methods";
			}
		}
		for (const fixture of fixtures) {
			const { name } = fixture;
			if (name === "OpenAPI") {
				let source = readFileSync(
					join(import.meta.dir, "../benchmarks/workloads/openapi.ts"),
					"utf8",
				);
				// Adapt older APIs only on base. If the subpath is absent, let tsc report it.
				if (
					allowCompileErrors &&
					supports('import { defineApi } from "crustjs/openapi"; void defineApi;')
				) {
					const adapted = cliFixture(source, fixtureRoot, "crustjs");
					legacyOpenApi = adapted !== source;
					source = adapted;
				}
				writeFileSync(consumer, source);
			} else if ("keys" in fixture) {
				writeFileSync(consumer, generateKeyConsumerSource(fixture.size, fixture.keys, syntax));
			} else if ("scoped" in fixture) {
				// Older builders cannot express subtree Extensions. Use identical source on both sides.
				writeFileSync(consumer, generateScopedConsumerSource(fixture.size));
			} else if ("runEach" in fixture) {
				const { size } = fixture;
				writeFileSync(consumer, generateConsumerSource(size, false, false, false, syntax, size));
			} else {
				const { size, wideAdd, wideContexts, wideExtensions } = fixture;
				writeFileSync(
					consumer,
					generateConsumerSource(size, wideAdd, wideContexts, wideExtensions, syntax),
				);
			}
			let diagnostics: string;
			try {
				diagnostics = run(
					[
						tsc,
						"--noEmit",
						"--incremental",
						"false",
						"--checkers",
						"1",
						"--extendedDiagnostics",
						"-p",
						fixtureRoot,
					],
					root,
				);
			} catch (error) {
				// A failing PR merge invalidates the comparison; an older base may predate a fixed limit.
				const code = allowCompileErrors ? String(error).match(/error (TS\d+):/)?.[1] : undefined;
				if (code === undefined) {
					throw error;
				}
				instantiations[name] = { error: code };
				continue;
			}
			instantiations[name] = parseExtendedDiagnostics(diagnostics);
			checkSeconds[name] = parseCheckSeconds(diagnostics);
		}
	} finally {
		rmSync(fixtureRoot, { recursive: true, force: true });
	}
	return { typescriptVersion: version, syntax, legacyOpenApi, instantiations, checkSeconds };
}

if (import.meta.main) {
	const [mode, base, head, ...rest] = process.argv.slice(2);
	try {
		if (mode !== "compare" || base === undefined || head === undefined || rest.length > 0) {
			throw new Error(
				"usage: bun scripts/type-perf-report.ts compare <base checkout> <head checkout>",
			);
		}
		// A base that cannot compile a newer fixture is reported; the head must compile them all.
		console.log(JSON.stringify(comparisonArea(measure(base, true), measure(head, false)), null, 2));
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}
