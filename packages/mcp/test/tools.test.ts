import { snapshot as snapshotApp, defineCommand, defineExtension } from "crustjs";
import type { CommandSnapshot } from "crustjs";
import { completion } from "crustjs/completion";
import { confirmation, help, json, jsonInput, schema } from "crustjs/extensions";
import { describe, expect, it } from "vite-plus/test";

import { mcp } from "../src/extension.ts";
import { toolsFromSnapshot } from "../src/tools.ts";
import { defined, jsonSchemaOutput, passthrough } from "./support/helpers.ts";

const noop = () => {};

const metadataOnly = (command: CommandSnapshot): CommandSnapshot =>
	new Proxy(command, {
		get(target, key) {
			if (key !== "meta") {
				throw new Error(`read ${String(key)} of ${target.meta.name}`);
			}
			return target.meta;
		},
	});

describe("toolsFromSnapshot", () => {
	it("names tools by canonical path, skipping hidden, actionless, and mcp: false commands", async () => {
		const app = defineCommand("fixture", { description: "Fixture app" })
			.extend(mcp())
			.add(defineCommand("deploy", { description: "Deploy", aliases: ["d"] }).action(noop))
			.add(
				defineCommand("group")
					.add(defineCommand("leaf").action(noop))
					.add(
						defineCommand("dangerous", { mcp: false })
							.action(noop)
							.add(defineCommand("nested").action(noop)),
					),
			)
			.add(
				defineCommand("secret", { hidden: true })
					.action(noop)
					.add(defineCommand("child").action(noop)),
			);
		const tools = toolsFromSnapshot(await snapshotApp(app));
		expect(tools.map((tool) => [tool.name, tool.path])).toEqual([
			["deploy", ["deploy"]],
			["group_leaf", ["group", "leaf"]],
		]);
		expect(tools[0]?.description).toBe("Deploy");
	});

	it("ends a deprecated command's description with its marker", async () => {
		const app = defineCommand("cli").add(
			defineCommand("deploy", { description: "Deploy", deprecated: "Use ship." }).action(noop),
		);
		const [tool] = toolsFromSnapshot(await snapshotApp(app));
		expect(tool?.description).toBe("Deploy [deprecated: Use ship.]");
	});

	it("passes a command's mcp hints through as the tool's annotations", async () => {
		const app = defineCommand("cli")
			.extend(mcp())
			.add(defineCommand("status", { mcp: { readOnlyHint: true } }).action(noop))
			.add(
				defineCommand("reset", {
					mcp: { title: "Reset", destructiveHint: true, idempotentHint: true },
				}).action(noop),
			)
			.add(defineCommand("plain").action(noop));
		const tools = toolsFromSnapshot(await snapshotApp(app));
		expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
			["status", { readOnlyHint: true }],
			["reset", { title: "Reset", destructiveHint: true, idempotentHint: true }],
			["plain", undefined],
		]);
		expect(tools[2]).not.toHaveProperty("annotations");
	});

	it("rejects include paths that are not canonical command paths, listing each", async () => {
		const app = defineCommand("cli")
			.add(defineCommand("deploy", { aliases: ["d"] }).action(noop))
			.add(defineCommand("secret", { hidden: true }).action(noop));
		const snapshot = await snapshotApp(app);
		expect(() => toolsFromSnapshot(snapshot, { include: [["dpeloy"], ["d"], ["deploy"]] })).toThrow(
			'Unknown MCP include paths "dpeloy", "d"; include takes canonical command paths',
		);
		// [""] is not the root path [].
		expect(() => toolsFromSnapshot(snapshot, { include: [[""]] })).toThrow(
			"Unknown MCP include paths",
		);
		// A hidden command is still a real command.
		expect(toolsFromSnapshot(snapshot, { include: [["secret"]] }).map((tool) => tool.name)).toEqual(
			["deploy"],
		);
	});

	it("reads only the metadata of a hidden or mcp: false command", async () => {
		const snapshot = await snapshotApp(
			defineCommand("cli")
				.extend(mcp())
				.add(defineCommand("deploy").action(noop))
				.add(defineCommand("secret", { hidden: true }).action(noop))
				.add(defineCommand("local", { mcp: false }).action(noop)),
		);
		const { secret, local, ...rest } = snapshot.subCommands;
		const guarded = {
			...snapshot,
			subCommands: {
				...rest,
				secret: metadataOnly(defined(secret, "the secret command")),
				local: metadataOnly(defined(local, "the local command")),
			},
		};
		expect(toolsFromSnapshot(guarded).map((tool) => tool.name)).toEqual(["deploy"]);
		expect(toolsFromSnapshot(guarded, { include: [["deploy"]] }).map((tool) => tool.name)).toEqual([
			"deploy",
		]);
		expect(() => toolsFromSnapshot(guarded, { include: [["deploy", "x"], ["nope"]] })).toThrow(
			'Unknown MCP include paths "deploy x", "nope"',
		);
	});

	it("serves Extension commands only when included, and never Extension flags", async () => {
		const app = defineCommand("cli", { description: "CLI", version: "1.0.0" })
			.extend(help(), jsonInput(), json(), completion(), schema())
			.extend(mcp())
			.add(
				defineCommand("work")
					.flags({ fast: { type: "boolean" } })
					.action(noop),
			);
		const snapshot = await snapshotApp(app);
		const tools = toolsFromSnapshot(snapshot);
		expect(tools.map((tool) => tool.name)).toEqual(["work"]);
		expect(Object.keys(defined(tools[0], "the work tool").inputSchema.properties)).toEqual([
			"fast",
		]);
		expect(
			toolsFromSnapshot(snapshot, { include: [["schema"], ["mcp"], ["mcp", "config"]] }).map(
				(tool) => tool.name,
			),
		).toEqual(["work", "schema"]);
	});

	it("excludes Extension commands by default and never exposes the renamed server", async () => {
		const extra = defineExtension("test:extra").add(defineCommand("inspect").action(noop));
		const app = defineCommand("cli")
			.add(defineCommand("mcp", { mcp: { readOnlyHint: true } }).action(noop))
			.extend(extra, mcp({ commandName: "serve-mcp" }));
		const snapshot = await snapshotApp(app);
		expect(toolsFromSnapshot(snapshot).map((tool) => tool.name)).toEqual(["mcp"]);
		const include = [["inspect"], ["serve-mcp"], ["serve-mcp", "config"]];
		expect(toolsFromSnapshot(snapshot, { include }).map((tool) => tool.name)).toEqual([
			"mcp",
			"inspect",
		]);
	});

	it("exposes an actionable root under its own name", async () => {
		const rooted = defineCommand("cli").action(noop);
		const [root] = toolsFromSnapshot(await snapshotApp(rooted));
		expect(root).toMatchObject({ name: "cli", path: [] });
	});

	it("reads the root's mcp key as any command's", async () => {
		const hinted = defineCommand("cli", { mcp: { readOnlyHint: true } })
			.extend(mcp())
			.action(noop);
		const [root] = toolsFromSnapshot(await snapshotApp(hinted));
		expect(root).toMatchObject({ name: "cli", annotations: { readOnlyHint: true } });

		// As on any command, `false` covers everything under it.
		const excluded = defineCommand("cli", { mcp: false })
			.extend(mcp())
			.action(noop)
			.add(defineCommand("run").action(noop));
		expect(toolsFromSnapshot(await snapshotApp(excluded))).toEqual([]);
	});

	it("rejects tool-name collisions after filtering, naming both paths", async () => {
		const colliding = defineCommand("cli")
			.add(defineCommand("a_b").action(noop))
			.add(defineCommand("a").add(defineCommand("b").action(noop)));
		const collidingSnapshot = await snapshotApp(colliding);
		expect(() => toolsFromSnapshot(collidingSnapshot)).toThrow(
			'Commands "a_b" and "a b" both become MCP tool "a_b"',
		);
		const kept = defineCommand("cli")
			.extend(mcp())
			.add(defineCommand("a_b").action(noop))
			.add(defineCommand("a", { mcp: false }).add(defineCommand("b").action(noop)));
		expect(toolsFromSnapshot(await snapshotApp(kept)).map((tool) => tool.path)).toEqual([["a_b"]]);

		const rootClash = defineCommand("cli").action(noop).add(defineCommand("cli").action(noop));
		const rootClashSnapshot = await snapshotApp(rootClash);
		expect(() => toolsFromSnapshot(rootClashSnapshot)).toThrow(
			'Commands "<root>" and "cli" both become MCP tool "cli"',
		);
	});

	it("rejects names outside the MCP tool-name character set", async () => {
		const app = defineCommand("cli").add(defineCommand("do:it").action(noop));
		const appSnapshot = await snapshotApp(app);
		expect(() => toolsFromSnapshot(appSnapshot)).toThrow(
			'Command "do:it" would become MCP tool "do:it"',
		);
	});

	it("lists confirmation()'s yes input only on tools whose command uses confirmation", async () => {
		const app = defineCommand("fixture")
			.extend(confirmation())
			.add(defineCommand("drop").use(confirmation).action(noop))
			.add(defineCommand("list").action(noop));
		const properties = Object.fromEntries(
			toolsFromSnapshot(await snapshotApp(app)).map(({ name, inputSchema }) => [
				name,
				Object.keys(inputSchema.properties),
			]),
		);
		expect(properties).toEqual({ drop: ["yes"], list: [] });
	});

	it("advertises output schemas in the shape structuredContent takes", async () => {
		const DIALECT = "https://json-schema.org/draft/2020-12/schema";
		const node = { type: "object", properties: { name: { type: "string" } } };
		const app = defineCommand("cli")
			.add(
				defineCommand("user")
					.result(jsonSchemaOutput({ $schema: DIALECT, ...node }))
					.action(() => ({})),
			)
			.add(
				defineCommand("count")
					.result(jsonSchemaOutput({ $schema: DIALECT, type: "number" }))
					.action(() => 1),
			)
			.add(
				defineCommand("tree")
					.result(
						jsonSchemaOutput({
							type: "array",
							items: { $ref: "#/$defs/Node" },
							$defs: { Node: node },
						}),
					)
					.action(() => []),
			)
			.add(
				defineCommand("maybe")
					.result(jsonSchemaOutput({ anyOf: [node, { type: "null" }] }))
					.action(() => null),
			)
			.add(
				defineCommand("loop")
					.result(jsonSchemaOutput({ type: "array", items: { $ref: "#" } }))
					.action(() => []),
			)
			.add(
				defineCommand("pointer")
					.result(
						jsonSchemaOutput({
							type: "array",
							prefixItems: [{ type: "string" }],
							items: { $ref: "#/prefixItems/0" },
						}),
					)
					.action(() => []),
			)
			.add(
				defineCommand("plain")
					.result(passthrough)
					.action(() => 1),
			);
		const outputs = Object.fromEntries(
			toolsFromSnapshot(await snapshotApp(app)).map((tool) => [tool.name, tool.outputSchema]),
		);
		expect(outputs).toEqual({
			user: { $schema: DIALECT, ...node },
			count: {
				$schema: DIALECT,
				type: "object",
				properties: { result: { type: "number" } },
				required: ["result"],
			},
			tree: {
				type: "object",
				properties: { result: { type: "array", items: { $ref: "#/$defs/Node" } } },
				required: ["result"],
				$defs: { Node: node },
			},
			// Results may be objects or not, so structuredContent may or may not be wrapped.
			maybe: undefined,
			// `#` and `#/prefixItems/0` would resolve against the wrapper.
			loop: undefined,
			pointer: undefined,
			plain: undefined,
		});
	});

	it("rejects a command whose flat input would declare a name twice", async () => {
		const shared = defineCommand("cli").add(
			defineCommand("x")
				.args({ name: "name", type: "string" })
				.flags({ name: { type: "string" } })
				.action(noop),
		);
		const sharedSnapshot = await snapshotApp(shared);
		expect(() => toolsFromSnapshot(sharedSnapshot)).toThrow(
			'Command "x" declares "name" more than once',
		);
	});
});
