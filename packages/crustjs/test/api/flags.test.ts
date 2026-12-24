import { describe, expect, it } from "vite-plus/test";

import { defineArg, defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { snapshot } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import { unwrap } from "../support/helpers.ts";
import type { Equal, Expect } from "../support/helpers.ts";

describe("defineFlag", () => {
	it("feeds .flags() with the same record typing as an inline literal", async () => {
		const verbose = defineFlag({ type: "boolean" });
		const app = defineCommand("cli").flags({ verbose, output: { type: "string", short: "o" } });

		type Flags = (typeof app)["_types"]["flags"];
		type _Verbose = Expect<Equal<Flags["verbose"], { readonly type: "boolean" }>>;
		type _Output = Expect<Equal<Flags["output"], { readonly type: "string"; readonly short: "o" }>>;
		expect((await snapshot(app)).flags).toEqual({
			verbose: { type: "boolean", negatable: false },
			output: { type: "string", short: "o", negatable: false },
		});
	});
});

describe("defineFlag(def)", () => {
	it("returns a frozen definition that takes its name from the key it is attached under", async () => {
		const format = defineFlag({ type: "string", choices: ["json", "yaml"], default: "json" });
		type _Format = Expect<
			Equal<
				typeof format,
				{
					readonly type: "string";
					readonly choices: readonly ["json", "yaml"];
					readonly default: "json";
				}
			>
		>;
		expect(Object.isFrozen(format)).toBe(true);
		expect(Object.isFrozen(format.choices)).toBe(true);

		const app = defineCommand("cli")
			.flags({ format, output: format })
			.action(({ flags }) => flags);
		expect(Object.keys((await snapshot(app)).flags)).toEqual(["format", "output"]);
		expect(await run(app, [], { flags: { output: "yaml" } })).toMatchObject({
			status: "completed",
			result: { format: "json", output: "yaml" },
		});
	});

	it("owns and freezes exclusive members without freezing caller data", () => {
		const member = { type: "string" as const, aliases: ["src"] };
		const flags = { source: member };
		const group = defineFlag({ type: "exclusive", flags });
		member.aliases.push("later");
		expect(group.flags.source.aliases).toEqual(["src"]);
		expect(Object.isFrozen(group.flags)).toBe(true);
		expect(Object.isFrozen(group.flags.source)).toBe(true);
		expect(Object.isFrozen(group.flags.source.aliases)).toBe(true);
		expect(Object.isFrozen(flags)).toBe(false);
		expect(Object.isFrozen(member)).toBe(false);
	});

	it("checks the definition eagerly without a name", () => {
		expect(() => defineFlag({ type: "boolean", short: "xx" })).toThrow(
			expect.objectContaining({
				message: 'Flag short "xx" must be one character',
				details: { subject: "flag", reason: "invalid-short" },
			}),
		);
	});
});

describe("defineArg", () => {
	it("feeds .args() with the same tuple typing as an inline literal", async () => {
		const target = defineArg("target", { type: "string", required: true });
		const app = defineCommand("cli").args(target, { name: "count", type: "number", default: 1 });

		type Args = (typeof app)["_types"]["args"];
		type _Args = Expect<
			Equal<
				Args,
				readonly [
					{ readonly name: "target"; readonly type: "string"; readonly required: true },
					{ readonly name: "count"; readonly type: "number"; readonly default: 1 },
				]
			>
		>;
		expect((await snapshot(app)).args.map((def) => def.name)).toEqual(["target", "count"]);
	});
});

describe("checked local definitions", () => {
	it("checks at consumption and snapshots only structural collections", () => {
		const aliases = ["v"];
		const input = { type: "string" as const, aliases, choices: ["a"], default: "a" };
		aliases.push("v");
		expect(() => defineFlag(input)).toThrow("repeats");
		aliases.pop();
		const flag = defineFlag(input);
		aliases.push("later");
		expect(flag.aliases).toEqual(["v"]);
	});
});

describe("checked attachments", () => {
	it("owns definition collections", async () => {
		const choices = ["a"];
		const defaults = ["a"];
		const attached = defineCommand("cli")
			.flags({ mode: { type: "string", multiple: true, choices, default: defaults } })
			.action(({ flags }) => flags.mode);
		choices.length = 0;
		defaults[0] = "b";
		expect(await run(attached, [], {})).toMatchObject({ result: ["a"] });
	});
});

it("defers helper parsers until invocation and calls them once", async () => {
	let calls = 0;
	const flag = defineFlag({
		type: "string",
		parse: (raw: string) => {
			calls++;
			return raw.toUpperCase();
		},
	});
	const app = defineCommand("cli")
		.flags({ value: flag })
		.action(({ flags }) => flags.value);
	expect(calls).toBe(0);
	expect(await unwrap(run(app, [], { flags: { value: "input" } }))).toMatchObject({
		result: "INPUT",
	});
	expect(calls).toBe(1);
});

it("preserves default payload identity", async () => {
	const payload = { key: "value" };
	const endpoint = new URL("https://example.com");
	const defaults = defineCommand("cli")
		.flags({
			json: { type: "json", default: payload },
			url: { type: "url", multiple: true, default: [endpoint] },
		})
		.action(({ flags }) => flags);
	const outcome = await run(defaults, []);
	if (outcome.status !== "completed") {
		throw new Error("Expected completed invocation");
	}
	expect(outcome.result.json).toBe(payload);
	expect(outcome.result.url[0]).toBe(endpoint);
	expect(Object.isFrozen(payload)).toBe(false);
	expect(Object.isFrozen(endpoint)).toBe(false);
});

it("keeps occurrence results mutable without exposing stored defaults", async () => {
	const app = defineCommand("cli")
		.flags({ mode: { type: "string", multiple: true, default: ["a"] } })
		.action(({ flags }) => {
			flags.mode.push("b");
			return flags.mode;
		});
	expect(await run(app, [])).toMatchObject({ result: ["a", "b"] });
	expect(await run(app, [])).toMatchObject({ result: ["a", "b"] });
});
