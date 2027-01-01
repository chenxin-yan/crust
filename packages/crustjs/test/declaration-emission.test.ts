import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// Inferred builder types must be nameable without private dist chunks (TS2742).

const repoRoot = resolve(import.meta.dirname, "../../..");
const corePkg = resolve(import.meta.dirname, "..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");

const CONSUMER_SOURCE = `import { at, execute, snapshot, run, runCommand, bindText, bindInput, bindDefaults, defineCommand, defineContext, defineError, defineDiagnostic, defineExtension, defineFlag, type AnyCrust } from "crustjs";
import type { CommandInputSchema } from "crustjs/tooling";
import { configCommand, configFlags, defineConfig } from "crustjs/config";
import { helpCommand, json, search } from "crustjs/extensions";
import { apiCommand, defineApi } from "crustjs/openapi";

export const settings = defineConfig({ name: "app", user: { region: { type: "string" } } });
export const bindings = configFlags(settings);
export const manage = configCommand(settings, { commandName: "settings" });
export const manual = helpCommand({ commandName: "guide" });
export const jsonFactory = json;
export const renderJson = json();
export const findCommand = search();
export const serviceOptions = { command: apiCommand, spec: new URL("./api.json", import.meta.url), baseUrl: "https://api.example.com" };
export const service = defineApi(serviceOptions);
export const serviceRoot = service.command("east");
export const guardedService = service.use(json).add("tools", defineCommand("remove").use(json));
export const guardedRoot = guardedService.command(defineCommand("west").extend(json()));
export const suiteWithService = defineCommand("suite").add(serviceRoot, serviceRoot.as("mirror"));

// Loads the tooling entry point's declarations, which are checked with and without exactOptionalPropertyTypes.
export type ToolingInput = CommandInputSchema;

export const Missing = defineError("MISSING", (id: string) => ({ message: "Missing", details: { id } }));
export const missing = new Missing("a");

export const localFlag = defineFlag({ type: "string", choices: ["a"], default: "a" });
export const localConfigured = defineCommand("local", { sections: [{ title: "Notes", body: "text" }] })
	.flags({ local: localFlag }).args({ name: "file", type: "string" });
export const deferredChild = defineCommand("lazy").defer(c => c.action(() => 1));
export const configuredChild = defineCommand("configured", { aliases: ["alias"] });
export const grouped = defineCommand("root").group("Tools", group => group.add(configuredChild));

export const checkedApp = defineCommand("checked")
	.args({ name: "file", type: "string", required: true })
	.action(({ args }) => args.file);
const server = defineExtension("server").flags({ port: { type: "integer" } });
export const copied = server.factory(extension => ({ ...extension }));
export const renamed = server.factory(extension => ({ ...extension, id: "visible" } as const));
export const configured = server.defaults(ctx => bindDefaults(ctx, { flags: { port: ctx.flags.port ?? 80 } }));
export const binder = defineExtension("bind").setup(ctx => {
	bindInput(ctx, { flags: { verbose: true } });
	bindText(ctx, { flags: { port: "8080" } });
});
export const limited = defineDiagnostic("LIMITED", (limit: number) => ({
	level: "warning", message: "Partial output", details: { limit },
}));
type Reason = { message: string; cause?: Reason };
export const explain = defineDiagnostic("REASON", (details: Reason) => ({
	level: "notice", message: details.message, details,
}));
type Json = string | number | boolean | null | readonly Json[] | { [key: string]: Json };
export const data = defineDiagnostic("DATA", (value: Json) => ({
	level: "notice", message: "Data", details: { value },
}));
const page = defineDiagnostic("PAGE", (cursor?: string) => ({
	level: "notice", message: "More results", details: cursor ? { cursor } : { limit: 1 },
}));
export const advice = defineExtension("vendor").preRun(({ report }) => {
	report(page("more"));
	report(limited(10));
	// @ts-expect-error A spread does not carry the diagnostic's identity.
	report({ ...limited(10) });
});
export const rootHandle = at(defineCommand("root"), []);
export const checkedHandle = at(checkedApp, []);
export const childHandle = at(checkedApp.add(configuredChild), ["alias"]);
export const nested = (context: Parameters<typeof runCommand>[0]) => runCommand(context, ["child"]);
export const checkedResult = run(checkedApp, [], { args: { file: "input" } });
export const erasedApp: AnyCrust = checkedApp;

// A spread copies the public type fields, not the registered application identity.
const copy = { ...defineCommand("copy") };
// @ts-expect-error -- a spread is not an application
const invalid: AnyCrust = copy;
// @ts-expect-error -- erased applications must also lose their identity on spread
void execute({ ...erasedApp });
// @ts-expect-error -- a spread cannot be inspected
void snapshot(copy);
// @ts-expect-error -- a spread cannot be invoked
void run(copy, []);
// @ts-expect-error -- a spread cannot bind a handle
void at(copy, []);

export const dynamicResult = run(erasedApp, [], { args: { file: "input" } });
export function dynamicCommand(name: string) {
	return defineCommand(name).action(() => name);
}

// Inferred defineFlag type remains structurally nameable
export const configFlag = defineFlag({
	type: "string",
	description: "Path to config file",
});

export const flags = {
	config: configFlag,
	quiet: defineFlag({ type: "boolean", short: "q", description: "Quiet mode" }),
} as const;

// Inferred builder type exposes the accumulated flag record
export const flagged = defineCommand("flagged").flags(flags);

export const apiKey = defineFlag({ type: "string", short: "k" });
// An unfinished fluent Context builder is itself a nameable exported type
export const authBuilder = defineContext("auth").flags({ "api-key": apiKey });
export const auth = authBuilder.setup(({ flags }) => ({
	apiKey: flags["api-key"],
}));

// Inferred setup input exposes the declared lazy Context bag and typed options
export const authenticatedApi = defineContext("authenticated-api")
	.use(auth)
	.setup(async ({ ctx }, options: { region: string } = { region: "us" }) => ({
		apiKey: (await ctx.auth).apiKey,
		region: options.region,
	}));

// A declared Context bag preserves the factory's value type; .use() chains
// accumulate the named Contexts
export const deploy = defineCommand("deploy")
	.use(auth)
	.use(authenticatedApi)
	.action(async ({ ctx }) => {
		void (await ctx.auth).apiKey;
		void (await ctx["authenticated-api"]).apiKey;
	});

// An exported Extension carries evaluated dependency intersections,
// ContextInstance tuples, and its contributed CommandDefinition tuple; a
// TS2742 regression here must fail emission.
export const telemetry = defineExtension("telemetry")
	.use(auth, authenticatedApi)
	.provide(auth())
	.add(deploy)
	.postRun(async ({ ctx }) => void (await ctx.auth));

// Inferred builder type references accumulated Context-owned flag shapes
export const app = defineCommand("consumer-cli")
	.flags(flags)
	.provide(auth(), authenticatedApi())
	.use(auth, authenticatedApi)
	.add(defineCommand("build").action(() => {}))
	.add(deploy);

// Metadata requirements must remain nameable through exported factories and builders.
export const stamp = defineExtension<"version", "stamp">("stamp", {scope:"root"}).factory(
	(extension, prefix: string) =>
		extension
			.flags({ prefix: { type: "string", default: prefix } })
			.renderer(({ stdout, stderr }) => ({ text: stdout.write, diag: stderr.write }))
			.preRun(({ rootCommand, stdout }) => stdout(rootCommand.meta.version)),
);
export const versionedApp = defineCommand("versioned", { version: "1.2.3" })
	.extend(stamp("release"))
	.add(defineCommand("show").action(() => 42));

// ~30 chained inline commands with chained .use() demands: generic depth
// must stay bounded (no TS2589) and every intermediate builder type must
// remain nameable in the emitted declarations.
export const inlineApp = defineCommand("inline-cli")
	.provide(auth(), authenticatedApi())
${Array.from(
	{ length: 30 },
	(_, index) => `	.add(
		defineCommand("inline-${index}")
			.use(auth)
			.use(authenticatedApi)
			.flags({ "inline-${index}-verbose": { type: "boolean" } })
			.args({ name: "inline-${index}-target", type: "string" })
			.action(async ({ args, flags, ctx }) => {
				void args["inline-${index}-target"];
				void flags["inline-${index}-verbose"];
				void (await ctx.auth).apiKey;
				return ${index};
			}),
	)`,
).join("\n")}
;
`;

// Demand checks must hold against dist exactly as in source; each directive
// turns into TS2578 if the shipped declarations stop rejecting its line.
const DEMAND_PROOF_SOURCE = `import { run, defineCommand, defineContext, defineExtension } from "crustjs";

const db = defineContext("db").setup(() => "ok");
const extension = defineExtension("demands")
	.use(db)
	.preRun(async ({ ctx }) => void (await ctx.db).toUpperCase());
const base = defineCommand("app").provide(db());
const extended = base.extend(extension);
// @ts-expect-error -- Extension demands make the builder no longer a plain provider root
export const substituted: typeof base = extended;

const config = defineContext("config").setup(() => ({ url: "memory://" }));
const pool = defineContext("pool")
	.use(config)
	.setup(async ({ ctx }) => await ctx.config);
const query = defineCommand("query").use(pool).action(async ({ ctx }) => void (await ctx.pool));
// @ts-expect-error -- a real pool's config dependency is unmet at invocation
void run(defineCommand("cli").provide(pool()).add(query), []);
// @ts-expect-error -- an inline .use(pool) demand is unmet at invocation
void run(defineCommand("cli").add(defineCommand("query").use(pool).action(() => {})), []);

// Controls: the same shapes compile once demands are met, regardless of provider order.
void run(defineCommand("cli").provide(config(), pool()).add(query), []);
// A provided \`.of()\` value needs nothing, so pool's config dependency is not demanded.
void run(defineCommand("cli").provide(pool.of({ url: "fake" })).add(query), []);
void run(defineCommand("cli").add(defineCommand("query").use(pool).action(() => {})).provide(pool(), config()), []);
export const sameDemands: typeof extended = base.extend(extension);
`;

let fixtureDir: string;

beforeAll(() => {
	fixtureDir = mkdtempSync(join(tmpdir(), "crust-dts-consumer-"));
	// Consume like a real dependency (package.json exports map in effect),
	// mirroring link:/node_modules resolution.
	mkdirSync(join(fixtureDir, "node_modules"), { recursive: true });
	symlinkSync(corePkg, join(fixtureDir, "node_modules/crustjs"));

	writeFileSync(join(fixtureDir, "consumer.ts"), CONSUMER_SOURCE);
	writeFileSync(
		join(fixtureDir, "downstream.ts"),
		`
import { explain } from "./out/consumer";
const { cause } = explain({ message: "outer" }).details;
if (cause) {
	const message: string = cause.message;
	// @ts-expect-error -- a recursive field must not become any during declaration emit
	cause.message = "changed";
}
`,
	);
	writeFileSync(
		join(fixtureDir, "tsconfig.downstream.json"),
		JSON.stringify({ extends: "./tsconfig.exact.json", include: ["downstream.ts"] }),
	);
	writeFileSync(join(fixtureDir, "demand-proof.ts"), DEMAND_PROOF_SOURCE);
	writeFileSync(
		join(fixtureDir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module: "esnext",
				moduleResolution: "bundler",
				target: "esnext",
				strict: true,
				declaration: true,
				emitDeclarationOnly: true,
				outDir: "out",
			},
			include: ["consumer.ts"],
		}),
	);
	writeFileSync(join(fixtureDir, "loose.ts"), LOOSE_SOURCE);
	writeFileSync(
		join(fixtureDir, "tsconfig.loose.json"),
		JSON.stringify({
			extends: "./tsconfig.json",
			compilerOptions: {
				declaration: false,
				emitDeclarationOnly: false,
				noEmit: true,
				strictNullChecks: false,
			},
			include: ["loose.ts"],
		}),
	);
	// Strictest consumer settings: shipped declarations are checked, not skipped.
	writeFileSync(
		join(fixtureDir, "tsconfig.exact.json"),
		JSON.stringify({
			extends: "./tsconfig.json",
			compilerOptions: {
				declaration: false,
				emitDeclarationOnly: false,
				noEmit: true,
				exactOptionalPropertyTypes: true,
				skipLibCheck: false,
			},
		}),
	);
	writeFileSync(
		join(fixtureDir, "tsconfig.demands.json"),
		JSON.stringify({
			extends: "./tsconfig.json",
			compilerOptions: { declaration: false, emitDeclarationOnly: false, noEmit: true },
			include: ["demand-proof.ts"],
		}),
	);
});

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

const LOOSE_SOURCE = `import { defineCommand, defineContext, defineExtension, defineFlag, run } from "crustjs";
import { configCommand, configFlags, defineConfig } from "crustjs/config";
import { help, helpCommand } from "crustjs/extensions";
import { apiCommand, defineApi } from "crustjs/openapi";

defineExtension("shared").owns({
	flags: { config: { shared: true, validate: ({ definition }) => { void definition.type; } } },
});

const options = { spec: { paths: {} }, baseUrl: "https://api.example.com" };
const client = defineApi({ ...options, command: undefined });
const service = defineApi({ ...options, command: apiCommand });
const off = defineCommand("cli").extend(client.extension);
const on = defineCommand("cli").extend(service.extension);
// @ts-expect-error -- undefined does not register the raw command or preview
void run(off, ["api", "preview"], { args: { target: ["/users"] } });
void run(on, ["api", "preview"], { args: { target: ["/users"] } });

const config = defineConfig({ name: "app", user: { region: { type: "string" } } });
const app = defineCommand("app").extend(help(), configFlags(config));
// @ts-expect-error -- help() does not register the help command
void run(app, ["help"]);
// @ts-expect-error -- configFlags() does not register the config command
void run(app, ["config"]);

const prefix = defineCommand("cli").args({ name: "source", type: "string", required: true });
const optional: { name: "dir"; type: "string"; required: undefined } = {
	name: "dir", type: "string", required: undefined,
};
prefix.args(optional);
// @ts-expect-error -- undefined does not make dir required, so a required argument cannot follow it
prefix.args(optional, { name: "target", type: "string", required: true });

const enabled = defineCommand("app").extend(helpCommand(), configCommand(config));
void run(enabled, ["help"]);
void run(enabled, ["config", "get"], { args: { key: "region" } });
// @ts-expect-error -- command paths remain closed without strictNullChecks
void run(enabled, ["config", "unknown"]);

defineCommand("cli").action(() => 1).print(n => n.toFixed());
// @ts-expect-error -- a printer still requires an action
defineCommand("cli").print(() => "nothing");

// An explicit provider tuple can end in an optional element; the required Contexts
// before it must still type the action's ctx and flags.
const a = defineContext("a").flags({ verbose: defineFlag({ type: "boolean" }) }).setup(() => 1);
const b = defineContext("b").setup(() => "b");
type Contexts = readonly [ReturnType<typeof a>, ReturnType<typeof b>?];

export function direct(contexts: Contexts) {
	return defineCommand("app").provide<Contexts>(...contexts).use(a).action(({ ctx, flags }) => {
		const value: Promise<number> = ctx.a;
		void [value, flags.verbose];
	});
}

export function viaExtension(contexts: Contexts) {
	const extension = defineExtension("optional-tail").provide<Contexts>(...contexts);
	return defineCommand("app").extend(extension).use(a).action(({ ctx, flags }) => {
		const value: Promise<number> = ctx.a;
		void [value, flags.verbose];
	});
}
`;

function compile(project: string) {
	const { status, stdout, stderr } = spawnSync(tscBin, ["-p", project], {
		cwd: fixtureDir,
		timeout: 60_000,
		encoding: "utf8",
	});
	return { status, output: stdout + stderr };
}

describe("declaration emission for consumers", () => {
	it("emits usable declarations for exported inferred types without TS2742/TS4058", () => {
		expect(compile(".")).toEqual({ status: 0, output: "" });
		expect(compile("tsconfig.downstream.json")).toEqual({ status: 0, output: "" });
	});

	it.each([
		["type-checks shipped declarations under exactOptionalPropertyTypes", "tsconfig.exact.json"],
		[
			"checks commands, printers and optional provider tuples without strictNullChecks",
			"tsconfig.loose.json",
		],
		[
			"rejects unmet Context and Extension demands against shipped declarations",
			"tsconfig.demands.json",
		],
	])("%s", (_title, project) => {
		expect(compile(project)).toEqual({ status: 0, output: "" });
	});

	it("imports shared-chunk types under their own names, which compiler errors print", () => {
		const declarations = readFileSync(join(corePkg, "dist/index.d.ts"), "utf8");
		expect(declarations).toMatch(/^import \{[^}]*\bCommandBuilder\b[^}]*\} from "\.\//m);
		expect(declarations).not.toMatch(/^import \{[^}]* as [^}]*\} from "\.\//m);
	});
});
