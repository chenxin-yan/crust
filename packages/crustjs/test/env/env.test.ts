import { describe, expect, it, vi } from "vite-plus/test";

import { defineEnv } from "../../src/env/index.ts";
import type { EnvOptions, EnvVarsDef } from "../../src/env/index.ts";
import { snapshot as snapshotApp, run, defineCommand, CrustError } from "../../src/index.ts";

type Schema = NonNullable<EnvVarsDef[string]["schema"]>;
type StandardInput = Parameters<Schema["~standard"]["validate"]>[0];

/** Minimal async Standard Schema (no vendor dependency). */
function schema(
	validate: (value: StandardInput) => { value: unknown } | { issues: Array<{ message: string }> },
): Schema {
	return {
		"~standard": { version: 1, vendor: "crust-test", validate: async (value) => validate(value) },
	};
}

async function read(vars: EnvVarsDef, options?: EnvOptions) {
	const env = defineEnv("env", vars, options);
	const outcome = await run(
		defineCommand("cli")
			.provide(env())
			.use(env)
			.action(async ({ ctx }) => ctx.env),
		[],
	);
	if (outcome.status === "failed") {
		throw outcome.error;
	}
	if (outcome.status !== "completed") {
		throw new Error(`unexpected ${outcome.status}`);
	}
	return outcome.result;
}

async function failure(vars: EnvVarsDef, options?: EnvOptions): Promise<CrustError<"ENV">> {
	try {
		await read(vars, options);
	} catch (error) {
		if (error instanceof CrustError && error.is("ENV")) {
			return error;
		}
		throw error;
	}
	throw new Error("expected ENV error");
}

const vars = {
	DATABASE_URL: { type: "url", required: true, description: "Postgres connection" },
	PORT: { type: "number", default: 3000 },
	LOG_LEVEL: { type: "string", choices: ["debug", "info", "warn"], default: "info" },
	TAGS: { type: "string", multiple: true, delimiter: "," },
} as const;

describe("defineEnv", () => {
	it("coerces, splits, and defaults through the flag pipeline", async () => {
		const value = await read(vars, {
			source: { DATABASE_URL: "postgres://db/app", TAGS: "a,,b," },
		});
		expect(value).toEqual({
			DATABASE_URL: new URL("postgres://db/app"),
			PORT: 3000,
			LOG_LEVEL: "info",
			TAGS: ["a", "b"],
		});
	});

	it("reads boolean words in any case, and an empty boolean as unset", async () => {
		const flags = { CI: { type: "boolean" }, DEBUG: { type: "boolean", required: true } } as const;
		expect(await read(flags, { source: { CI: "Yes", DEBUG: "off" } })).toEqual({
			CI: true,
			DEBUG: false,
		});
		const error = await failure(flags, { source: { CI: "maybe", DEBUG: "" } });
		expect(error.details.issues).toEqual([
			{ name: "CI", expected: "boolean", received: "invalid" },
			{ name: "DEBUG", expected: "boolean", received: "missing" },
		]);
	});

	it("defaults the source to process.env, read at first access", async () => {
		const env = defineEnv("env", { CRUST_ENV_TEST_PORT: { type: "number" } });
		const app = defineCommand("cli")
			.provide(env())
			.use(env)
			.action(async ({ ctx }) => ctx.env);
		vi.stubEnv("CRUST_ENV_TEST_PORT", "42");
		try {
			await expect(run(app, [])).resolves.toMatchObject({ result: { CRUST_ENV_TEST_PORT: 42 } });
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it("aggregates every missing and invalid variable without values", async () => {
		const secret = "hunter2-secret";
		const error = await failure(
			{
				...vars,
				JSON_CFG: { type: "json" },
				CUSTOM: {
					type: "string",
					parse: (raw: string) => {
						throw new Error(`bad ${raw}`);
					},
				},
				MODE: { type: "string", schema: schema(() => ({ issues: [{ message: `no ${secret}` }] })) },
			},
			{
				source: {
					DATABASE_URL: secret,
					PORT: secret,
					LOG_LEVEL: secret,
					JSON_CFG: secret,
					CUSTOM: secret,
					MODE: secret,
				},
			},
		);
		expect(error.details.issues).toEqual([
			{ name: "DATABASE_URL", expected: "url", received: "invalid" },
			{ name: "PORT", expected: "number", received: "invalid" },
			{ name: "LOG_LEVEL", expected: "one of: debug, info, warn", received: "invalid" },
			{ name: "JSON_CFG", expected: "json", received: "invalid" },
			{ name: "CUSTOM", expected: "value accepted by parse", received: "invalid" },
			{ name: "MODE", expected: "value accepted by schema", received: "invalid" },
		]);
		expect(error.cause).toBeUndefined();
		expect(error.message).toContain("PORT: invalid (expected number)");
		expect(`${error.message}${JSON.stringify(error)}${String(error.stack)}`).not.toContain(secret);
	});

	it("keeps a parsed value that has a then as it is", async () => {
		const payload = new Proxy(
			{
				// oxlint-disable-next-line unicorn/no-thenable -- hostile payload fixture proves the value is not awaited.
				get then() {
					throw new Error("unnecessary then inspection");
				},
			},
			{
				getPrototypeOf() {
					throw new Error("unnecessary Promise inspection");
				},
			},
		);
		const value = await read(
			{ KEY: { type: "string", parse: () => payload } },
			{ source: { KEY: "x" } },
		);
		expect(value.KEY).toBe(payload);
	});

	it("reports a variable whose schema fails with no issues as invalid", async () => {
		const error = await failure(
			{ MODE: { type: "string", schema: schema(() => ({ issues: [] })) } },
			{ source: { MODE: "x" } },
		);
		expect(error.details.issues).toEqual([
			{ name: "MODE", expected: "value accepted by schema", received: "invalid" },
		]);
	});

	it("reports required and zero-occurrence variables as missing", async () => {
		const error = await failure(
			{
				KEY: { type: "string", required: true },
				LIST: { type: "string", multiple: true, delimiter: ",", required: true },
				OPTIONAL: { type: "string" },
			},
			{ source: { LIST: ",," } },
		);
		expect(error.details.issues).toEqual([
			{ name: "KEY", expected: "string", received: "missing" },
			{ name: "LIST", expected: "list of string", received: "missing" },
		]);
	});

	it("keeps empty strings unless emptyStringAsUndefined", async () => {
		const defs = { NAME: { type: "string", default: "anon" } } as const;
		await expect(read(defs, { source: { NAME: "" } })).resolves.toEqual({ NAME: "" });
		await expect(
			read(defs, { source: { NAME: "" }, emptyStringAsUndefined: true }),
		).resolves.toEqual({ NAME: "anon" });
		const error = await failure(
			{ KEY: { type: "string", required: true } },
			{ source: { KEY: "" }, emptyStringAsUndefined: true },
		);
		expect(error.details.issues).toEqual([
			{ name: "KEY", expected: "string", received: "missing" },
		]);
	});

	it("rejects blank numbers instead of reading them as 0", async () => {
		const error = await failure(
			{ PORT: { type: "number", default: 3000 }, RETRIES: { type: "number" } },
			{ source: { PORT: "", RETRIES: "  " } },
		);
		expect(error.details.issues).toEqual([
			{ name: "PORT", expected: "number", received: "invalid" },
			{ name: "RETRIES", expected: "number", received: "invalid" },
		]);
	});

	it("reads only own source properties, including prototype-like names", async () => {
		const source = Object.defineProperty({}, "__proto__", { value: "7", enumerable: true });
		const value = await read(
			{ ["__proto__"]: { type: "number" }, constructor: { type: "string" } } as const,
			{ source },
		);
		expect(Object.hasOwn(value, "__proto__")).toBe(true);
		expect(value).toStrictEqual({ ["__proto__"]: 7, constructor: undefined });
	});

	it("skipValidation returns declared raw values without defaults or coercion", async () => {
		await expect(
			read(vars, {
				skipValidation: true,
				emptyStringAsUndefined: true,
				source: { PORT: "not-a-number", TAGS: "", EXTRA: "x" },
			}),
		).resolves.toStrictEqual({
			DATABASE_URL: undefined,
			PORT: "not-a-number",
			LOG_LEVEL: undefined,
			TAGS: undefined,
		});
	});
});

function definitionError(define: () => void): CrustError<"DEFINITION"> {
	try {
		define();
	} catch (error) {
		if (error instanceof CrustError && error.is("DEFINITION")) {
			return error;
		}
		throw error;
	}
	throw new Error("expected DEFINITION error");
}

describe("defineEnv definitions", () => {
	it("rejects an empty delimiter when defined, naming the variable", () => {
		const error = definitionError(() =>
			defineEnv("env", { TAGS: { type: "string", multiple: true, delimiter: "" } }),
		);
		expect(error.message).toContain('"TAGS"');
		expect(error.details).toMatchObject({ name: "TAGS", reason: "empty-delimiter" });
	});

	it("owns definitions and option settings at definition; source values stay live", async () => {
		const defs = {
			PORT: { type: "number", default: 3000 },
			LEVEL: { type: "string", choices: ["debug", "info"], default: "info" },
			TAGS: { type: "string", multiple: true, default: ["a"] },
		} satisfies EnvVarsDef;
		const source: Record<string, string | undefined> = {};
		const options = { source, skipValidation: false };
		const env = defineEnv("env", defs, options);
		defs.PORT.default = 1;
		defs.LEVEL.choices.push("bad");
		defs.TAGS.default.push("b");
		options.skipValidation = true;
		source.LEVEL = "debug";
		const app = defineCommand("cli")
			.provide(env())
			.use(env)
			.action(async ({ ctx }) => ctx.env);
		await expect(run(app, [])).resolves.toMatchObject({
			result: { PORT: 3000, LEVEL: "debug", TAGS: ["a"] },
		});
		const snapshot = await snapshotApp(app);
		expect(snapshot.meta.sections?.[0]?.body).toContain("[default: 3000]");
		expect(snapshot.meta.sections?.[0]?.body).toContain("[choices: debug, info]");
	});
});

describe("Environment section", () => {
	it("documents names and declared metadata on the providing command only", async () => {
		const env = defineEnv("env", vars, { source: { DATABASE_URL: "postgres://secret@db" } });
		const app = defineCommand("cli").add(
			defineCommand("db")
				.provide(env())
				.action(() => {}),
		);
		const snapshot = await snapshotApp(app);
		expect(snapshot.meta.sections ?? []).toEqual([]);
		expect(snapshot.subCommands.db?.meta.sections).toEqual([
			{
				title: "Environment",
				body: [
					"DATABASE_URL  Postgres connection",
					"PORT          [default: 3000]",
					'LOG_LEVEL     [default: "info"] [choices: debug, info, warn]',
					"TAGS",
				].join("\n"),
			},
		]);
	});
});
