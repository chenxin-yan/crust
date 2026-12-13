import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { completion } from "@crustjs/completion";
import { Crust, CrustError, defineCommand, defineContext, defineExtension } from "@crustjs/core";
import type { AnyCrust, RunOutcome } from "@crustjs/core";
import { json, nextSteps, schema } from "@crustjs/extensions";
import { defineApi } from "@crustjs/openapi";
import type { JsonObject } from "@crustjs/utils/json";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { acmeApi, requestBodySchema, userSchema } from "../../openapi/tests/fixtures/consumers.ts";
import { defined } from "../tests/helpers.ts";
import { mcp } from "./extension.ts";
import { createMcpServer, serveStdio, toolResultFromOutcome } from "./server.ts";
import type { McpServerOptions } from "./server.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0)) {
		await cleanup();
	}
});

/** A client connected to `app`'s server, and the server's end of the transport. */
async function connectPair(app: AnyCrust, options: McpServerOptions = {}) {
	const server = await createMcpServer(app, options);
	const client = new Client({ name: "test-client", version: "0.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
	cleanups.push(async () => {
		await client.close();
		await server.close();
	});
	return { client, serverTransport };
}

async function connect(app: AnyCrust, options: McpServerOptions = {}) {
	return (await connectPair(app, options)).client;
}

const contributed = defineExtension("test:contrib").add(
	defineCommand("extra", { description: "From an Extension" }, (c) =>
		c.action(() => ({ from: "extension" })),
	),
);

const fixture = new Crust("fixture", { description: "Fixture", version: "1.2.3" })
	.add(
		defineCommand("echo", { description: "Echo input" }, (c) =>
			c
				.args({ name: "word", type: "string", required: true })
				.flags({
					times: { type: "number", default: 1 },
					origin: { type: "url" },
					tag: { type: "string", multiple: true },
				})
				.action(({ args, flags }) => ({
					word: args.word.repeat(flags.times),
					origin: flags.origin?.href,
					tags: flags.tag,
				})),
		),
	)
	.add(
		defineCommand("print", (c) =>
			c.action(({ stdout, stderr }) => {
				stdout("plain output");
				stderr("noise");
			}),
		),
	)
	.add(defineCommand("date", (c) => c.action(() => new Date(0))))
	.add(defineCommand("scalar", (c) => c.action(() => 42)))
	.add(
		defineCommand("fail", (c) =>
			c.flags({ plain: { type: "boolean" }, coded: { type: "boolean" } }).action(({ flags }) => {
				if (flags.plain) {
					throw new Error("boom");
				}
				if (flags.coded) {
					throw Object.assign(new Error("No item 2"), { code: "NOT_FOUND" });
				}
				throw new CrustError("VALIDATION", "custom failure");
			}),
		),
	)
	.add(
		defineCommand("slow", (c) =>
			c.args({ name: "id", type: "string", required: true }).action(async ({ args, stdout }) => {
				stdout(`start ${args.id}`);
				await new Promise((resolve) => {
					setTimeout(resolve, args.id === "a" ? 30 : 1);
				});
				stdout(`end ${args.id}`);
				return { id: args.id };
			}),
		),
	)
	.add(defineCommand("secret", { hidden: true }, (c) => c.action(() => "hidden")))
	.extend(contributed);

describe("createMcpServer", () => {
	it("advertises the root identity and the filtered tool manifest", async () => {
		const client = await connect(fixture);
		expect(client.getServerVersion()).toMatchObject({ name: "fixture", version: "1.2.3" });
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual([
			"echo",
			"print",
			"date",
			"scalar",
			"fail",
			"slow",
		]);
		expect(tools[0]).toMatchObject({
			description: "Echo input",
			inputSchema: {
				type: "object",
				required: ["word"],
				properties: { origin: { type: "string", format: "uri" } },
			},
		});
		// Extension commands are tools only when included.
		const included = await connect(fixture, { include: [["extra"]] });
		expect((await included.listTools()).tools.map((tool) => tool.name)).toContain("extra");
		expect((await included.callTool({ name: "extra" })).structuredContent).toEqual({
			from: "extension",
		});
	});

	it("lists a command's mcp hints as its annotations and leaves mcp: false commands out", async () => {
		const app = new Crust("cli")
			.extend(mcp())
			.add(
				defineCommand("status", { mcp: { readOnlyHint: true, openWorldHint: false } }, (c) =>
					c.action(() => "ok"),
				),
			)
			.add(defineCommand("login", { mcp: false }, (c) => c.action(() => "signed in")));
		const client = await connect(app);
		const { tools } = await client.listTools();
		expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
			["status", { readOnlyHint: true, openWorldHint: false }],
		]);
		await expect(client.callTool({ name: "login" })).rejects.toThrow("Tool login not found");
	});

	it("runs typed input, converting url fields", async () => {
		const client = await connect(fixture);
		const result = await client.callTool({
			name: "echo",
			arguments: {
				word: "ab",
				times: 2,
				origin: "https://example.com/x",
				tag: ["one", "two"],
			},
		});
		const expected = {
			word: "abab",
			origin: "https://example.com/x",
			tags: ["one", "two"],
		};
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual(expected);
		expect(result.content).toEqual([{ type: "text", text: JSON.stringify(expected, null, 2) }]);
	});

	it("lists a json flag's schema shape and passes an object body to the schema", async () => {
		const user = {
			type: "object",
			properties: { name: { type: "string" } },
			required: ["name"],
		};
		const app = new Crust("app").add(
			defineCommand("create", (c) =>
				c
					.flags({ body: { type: "json", schema: jsonSchemaOutput(user) } })
					.action(({ flags }) => ({ body: flags.body })),
			),
		);
		const client = await connect(app);
		const [tool] = (await client.listTools()).tools;
		expect(tool?.inputSchema.properties?.body).toEqual(user);
		const result = await client.callTool({
			name: "create",
			arguments: { body: { name: "a", tags: ["x"] } },
		});
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({ body: { name: "a", tags: ["x"] } });
	});

	it("accepts -0 input, which JSON.parse can produce", async () => {
		const client = await connect(fixture);
		const result = await client.callTool({
			name: "echo",
			arguments: { word: "ab", times: -0, origin: "https://example.com/", tag: ["t"] },
		});
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({
			word: "",
			origin: "https://example.com/",
			tags: ["t"],
		});
	});

	it("reports Crust validation, thrown errors, and input shaping as tool errors", async () => {
		const client = await connect(fixture);
		const missing = await client.callTool({ name: "echo", arguments: {} });
		expect(missing).toMatchObject({
			isError: true,
			content: [{ type: "text", text: 'VALIDATION: Missing required argument "<word>"' }],
		});
		const wrongType = await client.callTool({ name: "echo", arguments: { word: 1 } });
		expect(wrongType).toMatchObject({
			isError: true,
			content: [{ type: "text", text: "PARSE: Expected a string for <word>." }],
		});
		const crust = await client.callTool({ name: "fail" });
		expect(crust).toMatchObject({
			isError: true,
			content: [{ type: "text", text: "VALIDATION: custom failure" }],
		});
		const plain = await client.callTool({ name: "fail", arguments: { plain: true } });
		expect(plain).toMatchObject({
			isError: true,
			content: [{ type: "text", text: "Error: boom" }],
		});
		const coded = await client.callTool({ name: "fail", arguments: { coded: true } });
		expect(coded).toMatchObject({
			isError: true,
			content: [{ type: "text", text: "NOT_FOUND: No item 2" }],
		});
		const badUrl = await client.callTool({
			name: "echo",
			arguments: { word: "x", origin: "not a url" },
		});
		expect(badUrl).toMatchObject({
			isError: true,
			content: [
				{
					type: "text",
					text: "PARSE: Invalid URL for --origin (missing protocol — e.g. https://example.com).",
				},
			],
		});
		// No `raw` input: words for another program are an argument the command declares.
		const raw = await client.callTool({ name: "echo", arguments: { word: "x", raw: ["-x"] } });
		expect(raw).toMatchObject({
			isError: true,
			content: [{ type: "text", text: 'PARSE: Unknown flag "--raw"' }],
		});
	});

	it("carries nextSteps() blocks in completed and failed tool results", async () => {
		class NotLoggedInError extends Error {}
		const status = defineCommand("status", (c) => c.action(() => {}));
		const login = defineCommand("login", (c) => c.action(() => {}));
		const app = new Crust("cli")
			.extend(
				nextSteps({
					onError: (error) =>
						error instanceof NotLoggedInError
							? [{ command: login, description: "Log in" }]
							: undefined,
				}),
			)
			.add(
				defineCommand("deploy", (c) =>
					c
						.use(nextSteps)
						.flags({ fail: { type: "boolean" } })
						.action(async ({ flags, ctx }) => {
							(await ctx.nextSteps).add(status, undefined, "Check the deployment");
							if (flags.fail) {
								throw new NotLoggedInError("not logged in");
							}
							return { ok: true };
						}),
				),
				status,
				login,
			);
		const client = await connect(app);
		expect(await client.callTool({ name: "deploy" })).toEqual({
			content: [
				{ type: "text", text: JSON.stringify({ ok: true }, null, 2) },
				{ type: "text", text: "Next steps:\n  Check the deployment:\n    cli status\n" },
			],
			structuredContent: { ok: true },
		});
		expect(await client.callTool({ name: "deploy", arguments: { fail: true } })).toEqual({
			content: [
				{ type: "text", text: "Error: not logged in" },
				{
					type: "text",
					text: "Next steps:\n  Log in:\n    cli login\n  Check the deployment:\n    cli status\n",
				},
			],
			isError: true,
		});
	});

	it("forwards cancellation per invocation and closes active Contexts on disconnect", async () => {
		const calls = Array.from({ length: 2 }, () => ({
			started: Promise.withResolvers<AbortSignal>(),
			disposed: Promise.withResolvers<void>(),
		}));
		const session = defineContext("session")
			.flags({ id: { type: "number", required: true } })
			.setup(({ flags, defer }) => {
				const call = defined(calls[flags.id], `a call ${flags.id}`);
				defer(() => call.disposed.resolve());
				return call;
			});
		const app = new Crust("cancellation").add(
			defineCommand("wait", (c) =>
				c.provide(session()).action(async ({ ctx, signal }) => {
					const call = await ctx.session;
					await new Promise<void>((resolve) => {
						signal.addEventListener("abort", () => resolve(), { once: true });
						call.started.resolve(signal);
					});
					signal.throwIfAborted();
				}),
			),
		);
		const client = await connect(app);
		const controller = new AbortController();
		const first = Promise.allSettled([
			client.callTool({ name: "wait", arguments: { id: 0 } }, { signal: controller.signal }),
		]);
		const second = Promise.allSettled([client.callTool({ name: "wait", arguments: { id: 1 } })]);
		const [firstSignal, secondSignal] = await Promise.all(
			calls.map((call) => call.started.promise),
		);
		controller.abort(new Error("cancelled by test"));
		expect(await first).toMatchObject([
			{ status: "rejected", reason: { message: expect.stringContaining("cancelled by test") } },
		]);
		expect(defined(firstSignal, "the first call's signal").aborted).toBe(true);
		expect(defined(secondSignal, "the second call's signal").aborted).toBe(false);
		await defined(calls[0], "the first call").disposed.promise;
		await client.close();
		expect(await second).toMatchObject([{ status: "rejected", reason: expect.any(Error) }]);
		expect(defined(secondSignal, "the second call's signal").aborted).toBe(true);
		await defined(calls[1], "the second call").disposed.promise;
	});

	it("binds prototype-named args and flags as own properties", async () => {
		// `__proto__` itself never crosses the SDK: its request parsing drops the key
		// before the handler runs. The manifest side is covered in tools.test.ts.
		const app = new Crust("proto").add(
			defineCommand("probe", (c) =>
				c
					.args({ name: "hasOwnProperty", type: "string", required: true })
					.flags({ constructor: { type: "string" }, toString: { type: "number" } })
					.action(({ args, flags }) => ({
						own: args.hasOwnProperty,
						constructor: flags.constructor ?? null,
						toString: flags.toString ?? null,
					})),
			),
		);
		const client = await connect(app);
		const { tools } = await client.listTools();
		const { inputSchema } = defined(tools[0], "the probe tool");
		expect(Object.keys(defined(inputSchema.properties, "the tool's input properties"))).toEqual([
			"hasOwnProperty",
			"constructor",
			"toString",
		]);
		expect(inputSchema.required).toEqual(["hasOwnProperty"]);
		const result = await client.callTool({
			name: "probe",
			arguments: { hasOwnProperty: "p", constructor: "c", toString: 7 },
		});
		expect(result.structuredContent).toEqual({ own: "p", constructor: "c", toString: 7 });
		// Omitting them must not read Object.prototype as supplied values.
		const omitted = await client.callTool({ name: "probe", arguments: { hasOwnProperty: "p" } });
		expect(omitted.structuredContent).toEqual({ own: "p", constructor: null, toString: null });
	});

	it("reads an ordinary result's next getter once", async () => {
		let reads = 0;
		const app = new Crust("getter").add(
			defineCommand("probe", (c) =>
				c.action(() => ({
					get next() {
						return ++reads;
					},
				})),
			),
		);
		const client = await connect(app);
		const result = await client.callTool({ name: "probe" });
		expect(result.structuredContent).toEqual({ next: 1 });
		expect(reads).toBe(1);
	});

	it("rejects hidden tools as unknown at the protocol level", async () => {
		const client = await connect(fixture);
		await expect(client.callTool({ name: "secret" })).rejects.toThrow("Tool secret not found");
	});

	it("keeps concurrent calls isolated and off process stdout", async () => {
		const client = await connect(fixture);
		const writeSync = vi.spyOn(process.getBuiltinModule("node:fs"), "writeSync");
		try {
			const [a, b] = await Promise.all([
				client.callTool({ name: "slow", arguments: { id: "a" } }),
				client.callTool({ name: "slow", arguments: { id: "b" } }),
			]);
			expect(a.structuredContent).toEqual({ id: "a" });
			expect(b.structuredContent).toEqual({ id: "b" });
			expect(writeSync.mock.calls.filter(([fd]) => fd === 1)).toEqual([]);
		} finally {
			writeSync.mockRestore();
		}
	});

	it("advertises output schemas that the results' structuredContent satisfies", async () => {
		const DIALECT = "https://json-schema.org/draft/2020-12/schema";
		const user = {
			type: "object",
			properties: { id: { type: "number" } },
			required: ["id"],
			additionalProperties: false,
		};
		const app = new Crust("cli")
			.add(
				defineCommand("rm", (c) =>
					c.output(jsonSchemaOutput({ $schema: DIALECT, ...user })).action(() => ({ id: 1 })),
				),
			)
			.add(
				defineCommand("count", (c) =>
					c.output(jsonSchemaOutput({ $schema: DIALECT, type: "number" })).action(() => 2),
				),
			);
		const client = await connect(app);
		const { tools } = await client.listTools();
		expect(tools).toMatchObject([
			{
				name: "rm",
				outputSchema: { $schema: DIALECT, ...user },
			},
			{
				name: "count",
				outputSchema: {
					$schema: DIALECT,
					type: "object",
					properties: { result: { type: "number" } },
					required: ["result"],
				},
			},
		]);
		// The SDK client validates structuredContent against the advertised outputSchema.
		expect((await client.callTool({ name: "rm" })).structuredContent).toEqual({ id: 1 });
		expect((await client.callTool({ name: "count" })).structuredContent).toEqual({ result: 2 });
	});

	it("rejects Extension flags as unknown tool input, so they never select a handler", async () => {
		const app = new Crust("cli").extend(json()).add(
			defineCommand("users", (c) =>
				c.output(jsonSchemaOutput({ type: "object" })).action(({ stdout }) => {
					stdout("ID  NAME");
					return { id: 1 };
				}),
			),
		);
		const client = await connect(app);
		const expected = {
			content: [{ type: "text", text: JSON.stringify({ id: 1 }, null, 2) }],
			structuredContent: { id: 1 },
		};
		const [tool] = (await client.listTools()).tools;
		expect(Object.keys(defined(tool, "a tool").inputSchema.properties ?? {})).toEqual([]);
		expect(await client.callTool({ name: "users" })).toEqual(expected);
		expect(await client.callTool({ name: "users", arguments: { json: true } })).toEqual({
			content: [
				{
					type: "text",
					text: 'PARSE: Flag "--json" is not command input: set it on the command line',
				},
			],
			isError: true,
		});
	});

	it("reports text-only results of tools with an outputSchema as errors", async () => {
		const app = new Crust("cli").add(
			defineCommand("count", (c) =>
				c.output(jsonSchemaOutput({ type: "number" })).action(() => -0),
			),
		);
		const client = await connect(app);
		await client.listTools();
		const unmet = {
			type: "text",
			text: "The command finished without a JSON result for this tool's outputSchema; its stdout follows",
		};
		// -0 does not survive JSON, so the result falls back to stdout.
		expect(await client.callTool({ name: "count" })).toEqual({
			content: [unmet, { type: "text", text: "" }],
			isError: true,
		});
	});

	it("reports completion --output-dir as a success, though it returns no script", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-mcp-completion-"));
		cleanups.push(() => rm(dir, { recursive: true, force: true }));
		const app = new Crust("cli", { version: "1.0.0" }).extend(completion());
		const client = await connect(app, { include: [["completion"]] });

		const result = await client.callTool({
			name: "completion",
			arguments: { shell: "bash", "output-dir": dir },
		});

		expect(result.isError).toBeUndefined();
		expect((await readdir(dir)).length).toBeGreaterThan(0);
	});

	it("reports a completed run with a non-zero exit code as a tool error, content unchanged", async () => {
		const app = new Crust("cli")
			.add(
				defineCommand("check", (c) =>
					c.output(jsonSchemaOutput({ type: "object" })).action(({ exitCode }) => {
						exitCode(3);
						return { problems: 2 };
					}),
				),
			)
			.add(
				defineCommand("count", (c) =>
					c.output(jsonSchemaOutput({ type: "number" })).action(({ exitCode, stdout }) => {
						stdout("no count");
						exitCode(1);
						return -0;
					}),
				),
			)
			.add(defineCommand("ok", (c) => c.action(({ exitCode }) => exitCode(0))));
		const client = await connect(app);
		await client.listTools();
		// structuredContent is kept, and the SDK client still validates it against the outputSchema.
		expect(await client.callTool({ name: "check" })).toEqual({
			content: [{ type: "text", text: JSON.stringify({ problems: 2 }, null, 2) }],
			structuredContent: { problems: 2 },
			isError: true,
		});
		// With isError set, a text-only result needs no structuredContent, so it is not reworded.
		expect(await client.callTool({ name: "count" })).toEqual({
			content: [{ type: "text", text: "no count\n" }],
			isError: true,
		});
		expect(await client.callTool({ name: "ok" })).not.toHaveProperty("isError");
	});

	it("sends progress notifications for yielded events when the request has a progress token", async () => {
		const app = new Crust("cli").add(
			defineCommand("sync", (c) =>
				c.action(async function* () {
					yield "fetching";
					yield { done: 1, total: 2 };
					yield "writing";
					return { synced: 2 };
				}),
			),
		);
		const client = await connect(app);
		const progress: Array<unknown> = [];
		const result = await client.callTool(
			{ name: "sync" },
			{ onprogress: (notification) => progress.push(notification) },
		);
		expect(result.structuredContent).toEqual({ synced: 2 });
		expect(progress).toEqual([
			{ progress: 1, message: "fetching" },
			{ progress: 2 },
			{ progress: 3, message: "writing" },
		]);
	});

	it("sends no progress notifications without a progress token", async () => {
		const app = new Crust("cli").add(
			defineCommand("sync", (c) =>
				c.action(async function* () {
					yield "fetching";
					return { synced: 1 };
				}),
			),
		);
		const { client, serverTransport } = await connectPair(app);
		const send = vi.spyOn(serverTransport, "send");
		const result = await client.callTool({ name: "sync" });
		expect(result.structuredContent).toEqual({ synced: 1 });
		expect(
			send.mock.calls.filter(
				([message]) => "method" in message && message.method === "notifications/progress",
			),
		).toEqual([]);
	});

	it("keeps the tool result when a progress notification fails to send", async () => {
		const app = new Crust("cli").add(
			defineCommand("sync", (c) =>
				c.action(async function* () {
					yield "fetching";
					return { synced: 1 };
				}),
			),
		);
		const { client, serverTransport } = await connectPair(app);
		const send = serverTransport.send.bind(serverTransport);
		let failed = 0;
		vi.spyOn(serverTransport, "send").mockImplementation(async (message, options) => {
			if (!("method" in message) || message.method !== "notifications/progress") {
				return send(message, options);
			}
			failed++;
			throw new Error("transport gone");
		});
		const result = await client.callTool({ name: "sync" }, { onprogress: () => {} });
		expect(failed).toBe(1);
		expect(result.structuredContent).toEqual({ synced: 1 });
	});
});

describe("OpenAPI commands", () => {
	const acme = defineApi(acmeApi).override({ listUsers: { hidden: true } });
	const app = new Crust("acme", { description: "Acme" })
		.extend(schema(), acme.extension)
		.add(...acme.commands);

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("MCP lists the visible generated commands as tools by default and calls one", async () => {
		const calls: Array<{ url: string; body: string }> = [];
		vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
			calls.push({
				url: url.href,
				body: typeof init.body === "string" ? init.body : await new Response(init.body).text(),
			});
			return Response.json({ id: "1", profile: { bio: "hi" } }, { status: 201 });
		});
		const client = await connect(app);

		const { tools } = await client.listTools();
		const create = tools.find((tool) => tool.name === "users_create-user");
		const result = await client.callTool({
			name: "users_create-user",
			arguments: { name: "Ada", "request-body": { profile: { bio: "hi" } } },
		});

		// The `api` command is the Extension's, so it is not a tool; the hidden command is left out.
		expect(tools.map((tool) => tool.name)).toEqual(["users_create-user"]);
		expect(create?.inputSchema.properties?.["request-body"]).toEqual(requestBodySchema);
		expect(create?.outputSchema).toEqual(userSchema);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({ id: "1", profile: { bio: "hi" } });
		expect(calls).toEqual([
			{
				url: "https://api.example.com/v1/users",
				body: '{"profile":{"bio":"hi"},"name":"Ada"}',
			},
		]);
	});

	it("MCP reads an override's mcp key as it reads a hand-written command's", async () => {
		const keyed = acme.override({
			listUsers: { hidden: false, mcp: { readOnlyHint: true } },
			createUser: { mcp: false },
		});
		const client = await connect(
			new Crust("acme").extend(mcp(), keyed.extension).add(...keyed.commands),
		);

		const { tools } = await client.listTools();
		expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
			["users_list-users", { readOnlyHint: true }],
		]);
	});

	it("MCP lists api preview only when included, as a tool whose result is the preview", async () => {
		vi.stubGlobal("fetch", () => {
			throw new Error("fetch called");
		});

		const hidden = await (await connect(app)).listTools();
		const client = await connect(app, { include: [["api", "preview"]] });
		const { tools } = await client.listTools();
		const result = await client.callTool({
			name: "api_preview",
			arguments: { target: ["users", "create-user"], argv: ["--name", "Ada"] },
		});

		expect(hidden.tools.map((tool) => tool.name)).not.toContain("api_preview");
		expect(tools.map((tool) => tool.name)).toContain("api_preview");
		expect(tools.find((tool) => tool.name === "api_preview")?.outputSchema).toMatchObject({
			required: ["method", "url", "headers", "bodyKind", "body"],
		});
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({
			method: "POST",
			url: "https://api.example.com/v1/users",
			headers: { accept: "application/json", "content-type": "application/json" },
			bodyKind: "json",
			body: { name: "Ada" },
		});
	});

	it("MCP api preview reads no file for --body", async () => {
		const client = await connect(app, { include: [["api", "preview"]] });

		const result = await client.callTool({
			name: "api_preview",
			arguments: { target: ["/users"], body: `@${join(import.meta.dirname, "../package.json")}` },
		});

		expect(result.isError).toBe(true);
		expect(JSON.stringify(result)).toContain("PARSE: api preview: --body reads no file or stdin");
	});
});

describe('discovery: "progressive"', () => {
	const progressive = { discovery: "progressive" } as const;

	it("lists only search_tools, get_tool_details and call_tool", async () => {
		const client = await connect(fixture, progressive);
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual([
			"search_tools",
			"get_tool_details",
			"call_tool",
		]);
		expect(tools.every((tool) => tool.outputSchema === undefined)).toBe(true);
		await expect(client.callTool({ name: "echo", arguments: { word: "a" } })).rejects.toThrow(
			"Tool echo not found",
		);
	});

	it("searches the tool manifest, best first, up to the limit", async () => {
		const client = await connect(fixture, progressive);
		const search = async (args: JsonObject) =>
			(await client.callTool({ name: "search_tools", arguments: args })).structuredContent;
		expect(await search({ query: "echo the input" })).toEqual({
			result: [{ name: "echo", description: "Echo input" }],
		});
		expect(await search({ query: "slow date fail", limit: 2 })).toEqual({
			result: [{ name: "date" }, { name: "fail" }],
		});
		// Hidden and Extension commands are no tools, so search never finds them.
		expect(await search({ query: "secret extra" })).toEqual({ result: [] });
		const included = await connect(fixture, { ...progressive, include: [["extra"]] });
		expect(
			(await included.callTool({ name: "search_tools", arguments: { query: "extra" } }))
				.structuredContent,
		).toEqual({ result: [{ name: "extra", description: "From an Extension" }] });
	});

	it("details a tool as tools/list would list it", async () => {
		const app = new Crust("cli").add(
			defineCommand("count", { description: "Count" }, (c) =>
				c
					.args({ name: "what", type: "string" })
					.output(jsonSchemaOutput({ type: "number" }))
					.action(() => 2),
			),
		);
		const [listed] = (await (await connect(app)).listTools()).tools;
		const client = await connect(app, progressive);
		const details = await client.callTool({
			name: "get_tool_details",
			arguments: { name: "count" },
		});
		expect(details.structuredContent).toEqual(listed);
		expect(listed?.outputSchema).toMatchObject({ properties: { result: { type: "number" } } });
	});

	it("calls a tool as tools/call would, progress included", async () => {
		const direct = await connect(fixture);
		const client = await connect(fixture, progressive);
		for (const [name, args] of [
			["echo", { word: "ab", times: 2, origin: "https://example.com/" }],
			["echo", {}],
			["fail", undefined],
			["print", undefined],
		] as const) {
			expect(
				await client.callTool({ name: "call_tool", arguments: { name, arguments: args } }),
			).toEqual(await direct.callTool({ name, arguments: args }));
		}
		const app = new Crust("cli").add(
			defineCommand("sync", (c) =>
				c.action(async function* () {
					yield "fetching";
					return { synced: 1 };
				}),
			),
		);
		const progress: Array<unknown> = [];
		const result = await (
			await connect(app, progressive)
		).callTool(
			{ name: "call_tool", arguments: { name: "sync" } },
			{ onprogress: (notification) => progress.push(notification) },
		);
		expect(result.structuredContent).toEqual({ synced: 1 });
		expect(progress).toEqual([{ progress: 1, message: "fetching" }]);
	});

	it("rejects null arguments without running the command, as tools/call does", async () => {
		let ran = false;
		const app = new Crust("cli").add(
			defineCommand("probe", (c) =>
				c.action(() => {
					ran = true;
					return { executed: true };
				}),
			),
		);
		const direct = await connect(app);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test passes null arguments, as a client that ignores the schema does; the SDK's types forbid null.
		await expect(direct.callTool({ name: "probe", arguments: null as never })).rejects.toThrow(
			"Invalid tools/call request",
		);
		const client = await connect(app, progressive);
		await expect(
			client.callTool({ name: "call_tool", arguments: { name: "probe", arguments: null } }),
		).rejects.toThrow("call_tool: arguments must be an object");
		expect(ran).toBe(false);
	});

	it("rejects unknown tools and malformed requests at the protocol level", async () => {
		const client = await connect(fixture, progressive);
		const call = (name: string, args: JsonObject) => client.callTool({ name, arguments: args });
		await expect(call("call_tool", { name: "secret" })).rejects.toThrow("Tool secret not found");
		await expect(call("call_tool", { name: "extra" })).rejects.toThrow("Tool extra not found");
		await expect(call("get_tool_details", { name: "secret" })).rejects.toThrow(
			"Tool secret not found",
		);
		await expect(call("call_tool", { name: "echo", arguments: ["ab"] })).rejects.toThrow(
			"arguments must be an object",
		);
		await expect(call("search_tools", {})).rejects.toThrow("query must be a string");
		await expect(call("search_tools", { query: "x", limit: 0 })).rejects.toThrow(
			"limit must be an integer from 1 to 20",
		);
		await expect(call("get_tool_details", {})).rejects.toThrow("name must be a string");
	});
});

describe("serveStdio", () => {
	it("rejects before serving when the tool manifest is invalid", async () => {
		await expect(serveStdio(fixture, { include: [["nope"]] })).rejects.toThrow(
			'Unknown MCP include paths "nope"',
		);
	});
});

/** Standard Schema whose output converts to `jsonSchema`. */
function jsonSchemaOutput(jsonSchema: JsonObject) {
	return {
		"~standard": {
			version: 1 as const,
			vendor: "test",
			validate: (value: unknown) => ({ value }),
			jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
		},
	};
}

interface Cyclic {
	self?: Cyclic;
}

describe("toolResultFromOutcome", () => {
	type CompletedResult = Extract<RunOutcome<unknown>, { status: "completed" }>["result"];
	const completed = (result: CompletedResult) => ({
		status: "completed" as const,
		result,
		exitCode: 0,
		stdout: "out",
		stderr: "",
	});

	it.each([
		[
			"completed",
			completed({ a: 1 }),
			{ content: [{ type: "text", text: '{\n  "a": 1\n}' }], structuredContent: { a: 1 } },
		],
		[
			"handled",
			{
				status: "handled" as const,
				by: "test:h",
				exitCode: 0,
				stdout: "out",
				stderr: "",
			},
			{ content: [{ type: "text", text: "out" }] },
		],
		[
			"failed",
			{ status: "failed" as const, error: new Error("boom"), exitCode: 1, stdout: "", stderr: "" },
			{ content: [{ type: "text", text: "Error: boom" }], isError: true },
		],
		[
			"completed with a non-zero exit code",
			{ ...completed({ a: 1 }), exitCode: 3 },
			{
				content: [{ type: "text", text: '{\n  "a": 1\n}' }],
				structuredContent: { a: 1 },
				isError: true,
			},
		],
	])("appends non-empty stderr after a %s result", (_label, outcome, withoutStderr) => {
		expect(toolResultFromOutcome(outcome)).toEqual(withoutStderr);
		expect(toolResultFromOutcome({ ...outcome, stderr: "warn" })).toEqual({
			...withoutStderr,
			content: [...withoutStderr.content, { type: "text", text: "warn" }],
		});
	});

	it("falls back to stdout when a result getter throws", () => {
		const result = {
			get value() {
				throw new Error("result getter");
			},
		};
		expect(toolResultFromOutcome(completed(result))).toEqual({
			content: [{ type: "text", text: "out" }],
		});
	});

	it.each([
		["undefined", undefined],
		["a Date", new Date(0)],
	])("captures each result getter once, even if it would later return %s", (_label, later) => {
		let reads = 0;
		const result = {
			get value() {
				return ++reads === 1 ? 1 : later;
			},
		};
		const response = toolResultFromOutcome(completed(result));
		// Round-trip like a transport would; it must not reach the action's getter.
		// oxlint-disable-next-line unicorn/prefer-structured-clone -- checks what survives JSON, which `structuredClone` does not model.
		expect(JSON.parse(JSON.stringify(response))).toEqual({
			content: [{ type: "text", text: JSON.stringify({ value: 1 }, null, 2) }],
			structuredContent: { value: 1 },
		});
		expect(reads).toBe(1);
	});

	it.each(["object", "array", "symbol", "non-enumerable", "array length"])(
		"falls back when getter capture adds data: %s",
		(kind) => {
			let reads = 0;
			const added = vi.fn(() => 2);
			const result = kind.startsWith("array") ? [1] : { first: 1 };
			Object.defineProperty(result, Array.isArray(result) ? "0" : "first", {
				get() {
					reads++;
					if (kind === "array length" && Array.isArray(result)) {
						result.length = 2;
					} else {
						const key = Array.isArray(result) ? "1" : kind === "symbol" ? Symbol() : "added";
						Object.defineProperty(result, key, {
							enumerable: kind !== "non-enumerable",
							get: added,
						});
					}
					return 1;
				},
			});
			expect(toolResultFromOutcome(completed(result))).toEqual({
				content: [{ type: "text", text: "out" }],
			});
			expect(reads).toBe(1);
			expect(added).not.toHaveBeenCalled();
		},
	);

	const shared = { value: 1 };
	it.each([
		["null", null, { result: null }],
		["array", [1, "two"], { result: [1, "two"] }],
		["string", "hi", { result: "hi" }],
		["false", false, { result: false }],
		["object", { a: { b: [1] } }, { a: { b: [1] } }],
		// One object referenced twice is not a cycle.
		["shared reference", { first: shared, second: shared }, { first: shared, second: shared }],
		["shared reference in arrays", [shared, [shared]], { result: [shared, [shared]] }],
		["null-prototype object", Object.assign(Object.create(null), { a: 1 }), { a: 1 }],
		["own __proto__ key", JSON.parse('{"__proto__":{"a":1}}'), JSON.parse('{"__proto__":{"a":1}}')],
		// Left out, as JSON.stringify leaves it out.
		["object holding undefined", { a: undefined, b: 1 }, { b: 1 }],
	])("structures faithful JSON: %s", (_label, result, structured) => {
		expect(toolResultFromOutcome(completed(result))).toEqual({
			content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
			structuredContent: structured,
		});
	});

	it.each([
		["undefined", undefined],
		["BigInt", 1n],
		["NaN", Number.NaN],
		["negative zero", -0],
		["nested negative zero", { a: [-0] }],
		["array hole", Array(1)],
		["array hole masked by a named key", Object.assign(Array(1), { extra: 2 })],
		["array with a named property", Object.assign([1], { extra: 2 })],
		["array with a symbol key", Object.assign([1], { [Symbol("s")]: 2 })],
		["array subclass", new (class extends Array {})()],
		["object with a non-enumerable key", Object.defineProperty({}, "hidden", { value: 1 })],
		["function", () => {}],
		["Date", new Date(0)],
		["Map", new Map()],
		["URL", new URL("https://example.com")],
		["object with symbol key", { [Symbol("s")]: 1 }],
		[
			"cycle",
			(() => {
				const self: Cyclic = {};
				self.self = self;
				return self;
			})(),
		],
	])("falls back to stdout for lossy values: %s", (_label, result) => {
		expect(toolResultFromOutcome(completed(result))).toEqual({
			content: [{ type: "text", text: "out" }],
		});
	});
});
