import { parseJsonText } from "@crustjs/utils/json";
import { describe, expect, it } from "vite-plus/test";

import { run } from "../src/command/run-invocation.ts";
import { snapshot, defineContext, defineCommand, defineExtension } from "../src/index.ts";
import type { AnyCrust } from "../src/index.ts";
import { unwrap } from "./support/helpers.ts";

describe("runtime structured invocation", () => {
	it("checks choices and number ranges", async () => {
		const app = defineCommand("run").flags({
			tag: { type: "string", multiple: true, choices: ["ok"] },
			port: { type: "integer", min: 1 },
		});
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(unwrap(run(app, [], { flags: { tag: ["wrong"] } }))).rejects.toThrow(
			"Expected one of: ok",
		);
		await expect(unwrap(run(app, [], { flags: { port: 0 } }))).rejects.toThrow(
			"Expected an integer of at least 1 for --port.",
		);
	});

	it("preserves URL identity, copies JSON, and rejects wrong value kinds", async () => {
		const app = defineCommand("values")
			.flags({
				endpoint: { type: "url" },
				config: { type: "json" },
				configs: { type: "json", multiple: true },
			})
			.action(({ flags }) => flags);
		const endpoint = new URL("https://example.com");
		const config = { nested: [true, null, 3] };
		const result = await run(app, [], { flags: { endpoint, config } });
		if (result.status !== "completed") {
			throw new Error(`Expected a completed run, got ${result.status}`);
		}
		expect(result.result.endpoint).toBe(endpoint);
		expect(result.result.config).toEqual(config);
		expect(result.result.config).not.toBe(config);
		await expect(
			unwrap(
				// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
				run(app, [], { flags: { endpoint: "https://example.com" } }),
			),
		).rejects.toThrow("Expected a URL for --endpoint.");
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(unwrap(run(app, [], { flags: { config: [endpoint] } }))).rejects.toThrow(
			"Expected a JSON value for --config.",
		);
		// Without a schema, as with one, JSON data excludes NaN and nested class instances.
		await expect(unwrap(run(app, [], { flags: { config: Number.NaN } }))).rejects.toThrow(
			"Expected a JSON value for --config.",
		);
		await expect(
			unwrap(
				// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
				run(app, [], { flags: { config: { nested: endpoint } } }),
			),
		).rejects.toThrow("Expected a JSON value for --config.");
		// oxlint-disable-next-line no-sparse-arrays -- a hole in an occurrence array is under test.
		await expect(unwrap(run(app, [], { flags: { configs: [,] } }))).rejects.toThrow(
			"Expected a JSON value for --configs.",
		);
	});

	it("copies a JSON value nested 50,000 levels deep", async () => {
		const depth = 50_000;
		const data = parseJsonText(`${"[".repeat(depth)}${"]".repeat(depth)}`);
		const app = defineCommand("deep")
			.flags({ data: { type: "json" } })
			.action(({ flags }) => flags.data);

		const outcome = await unwrap(run(app, [], { flags: { data } }));
		if (outcome.status !== "completed") {
			throw new Error(`Expected a completed run, got ${outcome.status}`);
		}
		let copy: unknown = outcome.result;
		let given: unknown = data;
		let levels = 0;
		// Walked level by level, since a recursive comparison would overflow the stack too.
		while (Array.isArray(copy) && Array.isArray(given) && copy !== given) {
			levels += 1;
			copy = copy[0];
			given = given[0];
		}
		expect([levels, copy, given]).toEqual([depth, undefined, undefined]);
	});

	it("passes on an error a JSON value's getter throws, a TypeError included", async () => {
		const app = defineCommand("getter")
			.flags({ data: { type: "json" } })
			.action(() => {});
		const unreadable = new TypeError("unreadable");
		const data = {
			get n(): number {
				throw unreadable;
			},
		};

		const outcome = await run(app, [], { flags: { data } });
		expect(outcome.status === "failed" && outcome.error).toBe(unreadable);
	});

	it("validates required values and schemas before a noAction hook", async () => {
		let schemas = 0;
		const app = defineCommand("handled")
			.args({ name: "file", type: "string", required: true })
			.flags({
				config: {
					type: "string",
					schema: {
						"~standard": {
							version: 1,
							vendor: "test",
							validate: () => {
								schemas++;
								return { value: "parsed" };
							},
						},
					},
				},
			})
			.extend(defineExtension("handled").noAction(() => {}));
		const erased: AnyCrust = app;
		expect(await run(erased, [], {})).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", message: 'Missing required argument "<file>"' },
		});
		expect(schemas).toBe(0);
		expect(await run(erased, [], { args: { file: "a" }, flags: { config: "c" } })).toMatchObject({
			status: "handled",
			by: "handled",
		});
		expect(schemas).toBe(1);
		// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
		await expect(unwrap(run(app, [], { flags: { config: 3 } }))).rejects.toThrow(
			"Expected a string for --config.",
		);
	});
});

describe("local metadata boundaries", () => {
	it("checks metadata at consumption without narrowing independent inputs", async () => {
		const title = "Notes" as string;
		const audience: [string, ...Array<string>] = ["help"];
		const config = { sections: [{ title, body: "text", only: audience }] };
		const app = defineCommand("cli", config).flags({ verbose: { type: "boolean" } });
		audience.push("man");
		expect((await snapshot(app)).meta.sections?.[0]?.only).toEqual(["help"]);
		const child = defineCommand("child", { aliases: ["c", "c"] });
		expect(
			(await snapshot(defineCommand("cli").add(child))).subCommands.child?.meta.aliases,
		).toEqual(["c", "c"]);
	});
});

it("checks command relations at each actual destination and keeps Context setup lazy", async () => {
	let setups = 0;
	const owner = defineContext("owner")
		.flags({ token: { type: "string" } })
		.setup(() => ++setups);
	const definition = defineCommand("child").flags({ token: { type: "number" } });
	const definitions = [definition];
	const first = await snapshot(defineCommand("first").add(...definitions));
	expect(first.subCommands.child?.flags.token?.type).toBe("number");
	// The definition does not use owner, so its own token flag does not collide with owner's.
	const unrelated = defineCommand("second")
		.provide(owner())
		.use(owner)
		.add(...definitions);
	const second = await snapshot(unrelated);
	expect(second.flags.token?.type).toBe("string");
	expect(second.subCommands.child?.flags.token?.type).toBe("number");
	const demand = defineCommand("demand").use(owner);
	const missing = defineCommand("missing").add(demand);
	// @ts-expect-error -- known-invalid static contract; runtime regression deliberately exercises the consuming check.
	await expect(snapshot(missing)).rejects.toThrow("owner");
	const app = defineCommand("present").provide(owner()).add(demand);
	await snapshot(app);
	expect(setups).toBe(0);
});
