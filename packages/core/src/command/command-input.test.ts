import type { JsonObject } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { defined, parseJsonObject } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import { commandInputFields, commandInputSchema, parseCommandInput } from "./command-input.ts";
import { Crust, defineCommand } from "./crust.ts";
import type { ArgSnapshot, CommandSnapshot } from "./snapshot.ts";

const noop = () => {};
/** Minimal hand-rolled Standard Schema; the snapshot never sees it. */
const passthrough = {
	"~standard": { version: 1 as const, vendor: "test", validate: (value: unknown) => ({ value }) },
};

/** Standard Schema whose input converts to `jsonSchema`. */
function withInputJsonSchema(jsonSchema: JsonObject) {
	return {
		"~standard": {
			...passthrough["~standard"],
			jsonSchema: { input: () => jsonSchema, output: () => ({}) },
		},
	};
}

const send = defineCommand("send", (c) =>
	c
		.args(
			{ name: "target", type: "string", required: true, description: "Where" },
			{ name: "level", type: "string", choices: ["low", "high"], default: "low" },
			// Every variadic mode is an array of its values.
			{ name: "files", type: "path", variadic: "passthrough" },
		)
		.flags({
			count: { type: "number", required: true, default: 1 },
			"dry-run": { type: "boolean" },
			origin: { type: "url", multiple: true },
			home: { type: "url" },
			payload: { type: "json", description: "Any JSON" },
			port: { type: "string", parse: Number },
			mode: { type: "string", schema: passthrough },
		})
		.action(noop),
);

async function sendSnapshot() {
	return defined(
		(await new Crust("cli").add(send).snapshot()).subCommands.send,
		"the send command",
	);
}

const presentation = "presentation";
const yesContext = defineContext("yes")
	.flags({ yes: { type: "boolean", description: "Confirm" } })
	.setup(() => "yes");

/** An app whose `go` command parses an Extension flag and a Context-owned flag. */
async function extendedSnapshot() {
	const app = new Crust("cli")
		.extend(
			defineExtension(presentation)
				.flags({ input: { type: "string" }, help: { type: "boolean" } })
				.provide(yesContext()),
		)
		.add(defineCommand("go", (c) => c.use(yesContext).action(noop)));
	return defined((await app.snapshot()).subCommands.go, "the go command");
}

describe("commandInputSchema", () => {
	it("maps snapshot definitions onto JSON Schema", async () => {
		expect(commandInputSchema(await sendSnapshot(), ["send"])).toEqual({
			type: "object",
			properties: {
				target: { type: "string", description: "Where" },
				level: { type: "string", enum: ["low", "high"], default: "low" },
				files: { type: "array", items: { type: "string" } },
				count: { type: "number", default: 1 },
				"dry-run": { type: "boolean" },
				origin: { type: "array", items: { type: "string", format: "uri" } },
				home: { type: "string", format: "uri" },
				payload: { description: "Any JSON" },
				port: { type: "string" },
				mode: { type: "string" },
			},
			required: ["target"],
		});
	});

	it("omits unserializable defaults and detaches serializable defaults for discovery", async () => {
		const cycle = { self: {} };
		cycle.self = cycle;
		const throwing = {
			get value() {
				throw new Error("default getter");
			},
		};
		const ordinary = { value: 1 };
		const app = new Crust("cli")
			.flags({
				cycle: { type: "json", default: cycle },
				bigint: { type: "json", default: 1n, required: true },
				throwing: { type: "json", default: throwing },
				ordinary: { type: "json", default: ordinary },
				url: { type: "url", default: new URL("https://example.com/") },
			})
			.action(noop);
		const schema = commandInputSchema(await app.snapshot(), []);
		const properties = schema.properties;
		for (const name of ["cycle", "bigint", "throwing"]) {
			expect(properties[name]).not.toHaveProperty("default");
		}
		expect(schema.required).toBeUndefined();
		expect(properties.ordinary?.default).toEqual(ordinary);
		expect(properties.ordinary?.default).not.toBe(ordinary);
		expect(properties.url?.default).toBe("https://example.com/");
		expect(() => JSON.stringify(schema)).not.toThrow();
	});

	it("omits defaults containing non-finite numbers, which JSON would publish as null", async () => {
		const app = new Crust("cli")
			.flags({
				limit: { type: "number", default: Infinity },
				bounds: { type: "number", multiple: true, default: [0, -Infinity] },
				config: { type: "json", default: { ratio: Number.NaN } },
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		for (const name of ["limit", "bounds", "config"]) {
			expect(properties[name]).not.toHaveProperty("default");
		}
	});

	it("advertises JSON.stringify copies of defaults, dropping nested entries JSON cannot hold", async () => {
		const app = new Crust("cli")
			.flags({
				config: { type: "json", default: { keep: 1, gone: undefined, fn: noop } },
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		expect(properties.config?.default).toEqual({ keep: 1 });
	});

	it("maps schema and custom-parse definitions by token type; only declared required is required", async () => {
		const app = new Crust("cli").add(
			defineCommand("check", (c) =>
				c
					.args({ name: "id", schema: passthrough })
					.flags({
						mode: { type: "string", schema: passthrough },
						on: { type: "boolean", schema: passthrough },
						port: { type: "string", parse: Number },
						level: { type: "string", parse: Number, required: true },
					})
					.action(noop),
			),
		);
		const schema = commandInputSchema(
			defined((await app.snapshot()).subCommands.check, "the check command"),
			["check"],
		);
		expect(schema.properties).toMatchObject({
			id: { type: "string" },
			mode: { type: "string" },
			on: { type: "boolean" },
			port: { type: "string" },
			level: { type: "string" },
		});
		// Schema-owned requiredness is invisible; a custom parser's `required` is declared and kept.
		expect(schema.required).toEqual(["level"]);
	});

	it("advertises a schema's input JSON Schema when run() accepts its type", async () => {
		const app = new Crust("cli")
			.args(
				{ name: "level", schema: z.enum(["low", "high"]), description: "How loud" },
				{ name: "names", schema: z.array(z.string().min(3)), variadic: true },
			)
			.flags({
				endpoint: { type: "string", schema: z.url().describe("Where to send") },
				label: { type: "string", schema: z.string().min(3).default("abc") },
				on: { type: "boolean", schema: z.boolean() },
				contact: { type: "string", schema: z.email() },
				confirm: {
					type: "boolean",
					schema: withInputJsonSchema({ type: "boolean", enum: [true] }),
				},
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		expect(properties).toMatchObject({
			level: { type: "string", enum: ["low", "high"], description: "How loud" },
			names: { type: "array", items: { type: "string", minLength: 3 } },
			endpoint: { type: "string", format: "uri", description: "Where to send" },
			label: { type: "string", minLength: 3, default: "abc" },
			on: { type: "boolean" },
			contact: { type: "string", format: "email" },
			confirm: { type: "boolean", enum: [true] },
		});
		for (const name of ["level", "names", "endpoint", "label", "on", "contact"]) {
			expect(properties[name]).not.toHaveProperty("$schema");
		}
	});

	it("maps a schema whose JSON Schema run() would reject by its token type", async () => {
		const node = z.object({ name: z.string() });
		// Type-compatible, but its `$ref` would resolve against the command input schema's root.
		const referencing = withInputJsonSchema({
			type: "string",
			allOf: [{ $ref: "#/$defs/Name" }],
			$defs: { Name: { minLength: 1 } },
		});
		const app = new Crust("cli")
			// @ts-expect-error -- a variadic hands its schema string[]; only the JSON Schema mapping is tested
			.args({ name: "ids", schema: z.string(), variadic: true })
			.flags({
				port: { type: "string", schema: z.coerce.number(), description: "Port" },
				any: { type: "string", schema: z.union([z.string(), z.number()]) },
				when: { type: "string", schema: z.coerce.date() },
				ref: { type: "string", schema: referencing },
				// @ts-expect-error -- run() binds strings, never objects
				tags: { type: "string", multiple: true, schema: z.array(node) },
				// `items` covers only the rest; the numeric prefix would fail string binding.
				pair: {
					type: "string",
					multiple: true,
					schema: z.tuple([z.coerce.number()], z.string()),
				},
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		expect(properties).toMatchObject({
			ids: { type: "array", items: { type: "string" } },
			port: { type: "string", description: "Port" },
			any: { type: "string" },
			when: { type: "string" },
			ref: { type: "string" },
			tags: { type: "array", items: { type: "string" } },
		});
		expect(properties.port).toEqual({ type: "string", description: "Port" });
		expect(properties.ref).toEqual({ type: "string" });
		expect(properties.pair).toEqual({ type: "array", items: { type: "string" } });
	});

	it("advertises a json flag's schema input JSON Schema, whatever its type", async () => {
		const user = z.object({ name: z.string(), role: z.enum(["admin", "member"]).optional() });
		const app = new Crust("cli")
			.flags({
				body: { type: "json", schema: user, description: "User" },
				any: { type: "json", schema: z.union([z.string(), z.number()]) },
				ref: {
					type: "json",
					schema: withInputJsonSchema({ $ref: "#/$defs/User", $defs: { User: {} } }),
				},
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		expect(properties.body).toMatchObject({
			type: "object",
			properties: { name: { type: "string" }, role: { enum: ["admin", "member"] } },
			required: ["name"],
			description: "User",
		});
		expect(properties.body).not.toHaveProperty("$schema");
		expect(properties.any).toEqual({ type: ["string", "number"] });
		// A root-relative `$ref` would resolve against the command input schema; any JSON value.
		expect(properties.ref).toEqual({});
	});

	it("tells a json flag schema's `$ref` keyword from a property name or data", async () => {
		const node = z.object({
			name: z.string(),
			get children() {
				return z.array(node);
			},
		});
		const app = new Crust("cli")
			.flags({
				pointer: { type: "json", schema: z.object({ $ref: z.string(), name: z.string() }) },
				literal: {
					type: "json",
					schema: withInputJsonSchema({ enum: [{ $ref: "#" }], default: { $ref: "#" } }),
				},
				tree: { type: "json", schema: node },
			})
			.action(noop);
		const { properties } = commandInputSchema(await app.snapshot(), []);
		expect(properties.pointer).toMatchObject({
			type: "object",
			properties: { $ref: { type: "string" }, name: { type: "string" } },
		});
		expect(properties.literal).toEqual({ enum: [{ $ref: "#" }], default: { $ref: "#" } });
		// A recursive schema refers back to its own root.
		expect(properties.tree).toEqual({});
	});

	it("accepts prototype-named definitions as own properties", async () => {
		const app = new Crust("cli").add(
			defineCommand("probe", (c) =>
				c
					.args({ name: "__proto__", type: "string" })
					.flags({ constructor: { type: "string" }, hasOwnProperty: { type: "boolean" } })
					.action(noop),
			),
		);
		const { properties } = commandInputSchema(
			defined((await app.snapshot()).subCommands.probe, "the probe command"),
			["probe"],
		);
		expect(Object.hasOwn(properties, "__proto__")).toBe(true);
		expect(Object.getPrototypeOf(properties)).toBeNull();
		expect(properties["constructor"]).toEqual({ type: "string" });
		expect(properties["hasOwnProperty"]).toEqual({ type: "boolean" });
	});

	it("leaves out Extension flags and keeps Context-owned flags", async () => {
		const go = await extendedSnapshot();
		expect(go.flags.input?.extension).toBe(presentation);
		expect(go.flags.yes?.extension).toBeUndefined();
		expect(Object.keys(commandInputSchema(go, ["go"]).properties)).toEqual(["yes"]);
	});

	it("leaves env-backed flags optional and names the variable", async () => {
		const app = new Crust("cli").add(
			defineCommand("login", (c) =>
				c
					.flags({
						token: { type: "string", env: "TOKEN", required: true, description: "Token" },
						user: { type: "string", env: ["USER_NAME", "USER"] },
						scope: { type: "string", required: true },
					})
					.action(noop),
			),
		);
		const schema = commandInputSchema(
			defined((await app.snapshot()).subCommands.login, "the login command"),
			["login"],
		);
		expect(schema.properties.token).toEqual({
			type: "string",
			description: "Token (falls back to $TOKEN)",
		});
		expect(schema.properties.user).toEqual({
			type: "string",
			description: "Falls back to $USER_NAME, $USER",
		});
		expect(schema.required).toEqual(["scope"]);
	});

	it("maps integer, count, min, and max to JSON Schema", async () => {
		const app = new Crust("cli").add(
			defineCommand("scale", (c) =>
				c
					.args({ name: "replicas", type: "integer", min: 1 })
					.flags({
						ratio: { type: "number", min: 0, max: 1 },
						verbose: { type: "count", short: "v" },
					})
					.action(noop),
			),
		);
		const { properties } = commandInputSchema(
			defined((await app.snapshot()).subCommands.scale, "the scale command"),
			["scale"],
		);
		expect(properties).toEqual({
			replicas: { type: "integer", minimum: 1 },
			ratio: { type: "number", minimum: 0, maximum: 1 },
			verbose: { type: "integer", minimum: 0 },
		});
	});

	it("publishes only finite bounds, which are the ones that reject a value", async () => {
		const app = new Crust("cli").add(
			defineCommand("go", (c) =>
				c
					.flags({
						a: { type: "number", max: Number.POSITIVE_INFINITY },
						b: { type: "integer", min: Number.NaN, max: 3 },
					})
					.action(noop),
			),
		);
		const { properties } = commandInputSchema(
			defined((await app.snapshot()).subCommands.go, "the go command"),
			["go"],
		);
		expect(properties).toEqual({ a: { type: "number" }, b: { type: "integer", maximum: 3 } });
	});

	it("maps an exclusive group to one { flag, value } object per listed member", async () => {
		const app = new Crust("cli").flags({
			scope: {
				type: "exclusive",
				required: true,
				flags: {
					"org-id": { type: "string", description: "Organization" },
					all: { type: "boolean", deprecated: "Use --org-id." },
					legacy: { type: "string", hidden: true },
				},
			},
			target: {
				type: "exclusive",
				required: true,
				flags: { host: { type: "url", env: "HOST" }, local: { type: "boolean" } },
			},
			secret: { type: "string", hidden: true },
			old: { type: "string", deprecated: "Use --new." },
		});
		const schema = commandInputSchema(await app.snapshot(), []);
		expect(schema.properties).toEqual({
			scope: {
				oneOf: [
					{
						type: "object",
						description: "Organization",
						properties: { flag: { const: "org-id" }, value: { type: "string" } },
						required: ["flag", "value"],
						additionalProperties: false,
					},
					{
						type: "object",
						deprecated: true,
						properties: { flag: { const: "all" } },
						required: ["flag"],
						additionalProperties: false,
					},
				],
			},
			target: {
				oneOf: [
					{
						type: "object",
						description: "Falls back to $HOST",
						properties: { flag: { const: "host" }, value: { type: "string", format: "uri" } },
						required: ["flag", "value"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: { flag: { const: "local" } },
						required: ["flag"],
						additionalProperties: false,
					},
				],
			},
			old: { type: "string", deprecated: true },
		});
		// A member's variable may supply `target`.
		expect(schema.required).toEqual(["scope"]);
		expect(
			parseCommandInput(await app.snapshot(), {
				target: { flag: "host", value: "https://example.com/" },
				scope: { flag: "all" },
			}).flags,
		).toEqual({
			target: { flag: "host", value: new URL("https://example.com/") },
			scope: { flag: "all" },
		});
		// Another key stays, so `run()` refuses it as it does for every member.
		expect(
			parseCommandInput(await app.snapshot(), {
				target: { flag: "host", value: "https://example.com/", local: true },
			}).flags,
		).toEqual({ target: { flag: "host", value: new URL("https://example.com/"), local: true } });
	});

	it("leaves out a group with no listed member", async () => {
		const app = new Crust("cli").flags({
			scope: { type: "exclusive", flags: { legacy: { type: "boolean", hidden: true } } },
			target: {
				type: "exclusive",
				required: true,
				flags: { old: { type: "string", hidden: true } },
			},
			name: { type: "string" },
		});
		expect(commandInputSchema(await app.snapshot(), [])).toEqual({
			type: "object",
			properties: { name: { type: "string" } },
		});
	});

	it("rejects an arg and flag sharing a name, naming the path", async () => {
		const snapshot = await new Crust("cli")
			.add(
				defineCommand("x", (c) =>
					c
						.args({ name: "name", type: "string" })
						.flags({ name: { type: "string" } })
						.action(noop),
				),
			)
			.add(
				defineCommand("y", (c) =>
					c
						.args({ name: "out", type: "string" })
						.flags({ out: { type: "url", hidden: true } })
						.action(noop),
				),
			)
			.flags({ raw: { type: "string" } })
			.snapshot();
		expect(() =>
			commandInputSchema(defined(snapshot.subCommands.x, "the x command"), ["x"]),
		).toThrow(
			'Command "x" declares "name" more than once across args and flags; command input is one flat object',
		);
		// A hidden flag is unpublished but still input.
		expect(() =>
			commandInputSchema(defined(snapshot.subCommands.y, "the y command"), ["y"]),
		).toThrow('Command "y" declares "out" more than once across args and flags');
		// `raw` is an ordinary name.
		expect(commandInputSchema(snapshot, []).properties).toEqual({ raw: { type: "string" } });
	});
});

describe("commandInputFields", () => {
	it("lists arg names and url fields in declaration order", async () => {
		const app = new Crust("cli")
			.args({ name: "__proto__", type: "string" }, { name: "site", type: "url" })
			.flags({ origin: { type: "url", multiple: true }, count: { type: "number" } });
		expect(commandInputFields(await app.snapshot())).toEqual({
			urlFields: ["site", "origin"],
			argNames: ["__proto__", "site"],
		});
	});
});

describe("parseCommandInput", () => {
	it("splits flat input into args and flags, building URLs", async () => {
		const input = parseCommandInput(await sendSnapshot(), {
			target: "prod",
			files: ["a", "b"],
			count: 2,
			origin: ["https://a.example/", "https://b.example/"],
			home: "https://home.example/",
			payload: { nested: [1, null] },
			skipped: undefined,
		});
		expect(input).toEqual({
			args: { target: "prod", files: ["a", "b"] },
			flags: {
				count: 2,
				origin: [new URL("https://a.example/"), new URL("https://b.example/")],
				home: new URL("https://home.example/"),
				payload: { nested: [1, null] },
			},
		});
		expect(Object.getPrototypeOf(input.args)).toBeNull();
		expect(Object.getPrototypeOf(input.flags)).toBeNull();
	});

	it("leaves unknown names to run() validation", async () => {
		expect(parseCommandInput(await sendSnapshot(), { unknown: 1 })).toEqual({
			args: {},
			flags: { unknown: 1 },
		});
	});

	it("rejects Extension flags, naming where they are set", async () => {
		const go = await extendedSnapshot();
		expect(parseCommandInput(go, { yes: true })).toEqual({ args: {}, flags: { yes: true } });
		for (const name of ["input", "help"]) {
			const error = (() => {
				try {
					parseCommandInput(go, { [name]: "-" });
				} catch (error_) {
					return error_;
				}
				return undefined;
			})();
			expect(error).toBeInstanceOf(CrustError);
			expect(error).toMatchObject({
				code: "PARSE",
				message: `Flag "--${name}" is not command input: set it on the command line`,
				details: { flag: name, reason: "unknown-flag" },
			});
		}
	});

	it("binds args that share an Extension flag's name", async () => {
		const app = new Crust("cli")
			.extend(defineExtension(presentation).flags({ input: { type: "string" } }))
			.add(
				defineCommand("echo", (c) =>
					c.args({ name: "input", type: "string", required: true }).action(noop),
				),
			);
		const echo = defined((await app.snapshot()).subCommands.echo, "the echo command");
		expect(commandInputSchema(echo, ["echo"]).required).toEqual(["input"]);
		expect(parseCommandInput(echo, { input: "hello" })).toEqual({
			args: { input: "hello" },
			flags: {},
		});
	});

	it("binds prototype-named definitions as own properties", async () => {
		const snapshot = await new Crust("cli")
			.args({ name: "__proto__", type: "string" })
			.flags({ constructor: { type: "string" } })
			.snapshot();
		const input = parseCommandInput(
			snapshot,
			parseJsonObject('{"__proto__":"p","constructor":"c"}'),
		);
		const args = defined(input.args, "bound args");
		expect(Object.hasOwn(args, "__proto__")).toBe(true);
		expect(args["__proto__"]).toBe("p");
		expect(defined(input.flags, "bound flags")["constructor"]).toBe("c");
	});

	it.each([
		["a non-JSON value", { target: new Date(0) }, 'Expected a JSON value for "target"'],
		["a non-finite number", { count: Number.NaN }, 'Expected a JSON value for "count"'],
	])("rejects %s with PARSE", async (_label, values, message) => {
		const snapshot = await sendSnapshot();
		expect(() => parseCommandInput(snapshot, values)).toThrow(new CrustError("PARSE", message));
	});

	it("passes on an error a value's getter throws, a TypeError included", async () => {
		const snapshot = await sendSnapshot();
		const unreadable = new TypeError("unreadable");
		const target = {
			get name(): string {
				throw unreadable;
			},
		};
		let thrown: unknown;
		try {
			parseCommandInput(snapshot, { target });
		} catch (error) {
			thrown = error;
		}
		expect(thrown).toBe(unreadable);
	});

	it("rejects an invalid URL with PARSE, without the value or a cause", async () => {
		const snapshot = await sendSnapshot();
		for (const values of [{ home: "s3cr3t" }, { origin: ["https://a.example/", "s3cr3t"] }]) {
			const name = Object.keys(values)[0];
			const error = (() => {
				try {
					parseCommandInput(snapshot, values);
				} catch (error_) {
					return error_;
				}
				return undefined;
			})();
			expect(error).toEqual(
				new CrustError(
					"PARSE",
					`Invalid URL for --${name} (missing protocol — e.g. https://example.com).`,
				),
			);
			expect(error).toHaveProperty("cause", undefined);
		}
	});
});

const snapshotWith = (
	fields: Pick<CommandSnapshot, "args"> & Partial<Pick<CommandSnapshot, "flags">>,
): CommandSnapshot => ({
	meta: { name: "cli" },
	hasAction: true,
	flags: {},
	subCommands: {},
	...fields,
});

describe("snapshot reads", () => {
	// The bound published is the one checked for finiteness.
	it("publishes the numeric bound it checked", () => {
		let reads = 0;
		const arg: ArgSnapshot = {
			name: "count",
			type: "number",
			get min() {
				reads += 1;
				return reads === 1 ? 1 : Number.POSITIVE_INFINITY;
			},
		};
		const { properties } = commandInputSchema(snapshotWith({ args: [arg] }), []);
		expect(properties["count"]).toEqual({ type: "number", minimum: 1 });
	});

	// The published type is read before the bounds, as the branch that entered it was.
	it("reads the published type before the bounds", () => {
		let boundsRead = false;
		const arg: ArgSnapshot = {
			name: "count",
			get type() {
				return boundsRead ? "integer" : "number";
			},
			get min() {
				boundsRead = true;
				return 0;
			},
		};
		const { properties } = commandInputSchema(snapshotWith({ args: [arg] }), []);
		expect(properties["count"]).toMatchObject({ type: "number", minimum: 0 });
	});

	// A positional input never looks up the same-named flag.
	it("binds an argument's input without a same-named group's URL handling", () => {
		const flags: CommandSnapshot["flags"] = {
			target: {
				type: "exclusive",
				negatable: false,
				flags: { host: { type: "url", negatable: false } },
			},
		};
		const value = { flag: "host", value: "https://a.example/" };
		expect(
			parseCommandInput(snapshotWith({ args: [{ name: "target", type: "string" }], flags }), {
				target: value,
			}),
		).toEqual({ args: { target: value }, flags: {} });
	});
});
