// Generated commands are ordinary app commands: schema(), --llms, skills and MCP describe and run
// them like the commands an app writes.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Crust } from "@crustjs/core";
import { schema } from "@crustjs/extensions";
import { createMcpServer, mcp } from "@crustjs/mcp";
import { writeSkills } from "@crustjs/skills";
import { captureExecute } from "@crustjs/testing";
import { parseJsonText } from "@crustjs/utils/json";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { defineApi } from "../src/index.ts";
import { jsonObject } from "./helpers.ts";

const acme = defineApi({
	spec: {
		openapi: "3.1.0",
		paths: {
			"/users": {
				get: {
					operationId: "listUsers",
					tags: ["Users"],
					summary: "List users",
					responses: { "200": { description: "OK" } },
				},
				post: {
					operationId: "createUser",
					tags: ["Users"],
					summary: "Create a user",
					requestBody: {
						required: true,
						content: { "application/json": { schema: { $ref: "#/components/schemas/NewUser" } } },
					},
					responses: {
						"201": {
							description: "Created",
							content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
						},
					},
				},
			},
		},
		components: {
			schemas: {
				Profile: { type: "object", properties: { bio: { type: "string" } } },
				NewUser: {
					type: "object",
					required: ["name"],
					properties: {
						name: { type: "string" },
						profile: { $ref: "#/components/schemas/Profile" },
					},
				},
				User: {
					type: "object",
					properties: { id: { type: "string" }, profile: { $ref: "#/components/schemas/Profile" } },
				},
			},
		},
	},
	baseUrl: "https://api.example.com/v1/",
}).override({ listUsers: { hidden: true } });

const app = new Crust("acme", { description: "Acme" })
	.extend(schema(), acme.extension)
	.add(...acme.commands);

const body = {
	description: "The request body as JSON; body field flags are merged over it",
	type: "object",
	properties: {
		name: { type: "string" },
		profile: { type: "object", properties: { bio: { type: "string" } } },
	},
};
const user = {
	type: "object",
	properties: {
		id: { type: "string" },
		profile: { type: "object", properties: { bio: { type: "string" } } },
	},
};

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
	vi.unstubAllGlobals();
	for (const cleanup of cleanups.splice(0)) {
		await cleanup();
	}
});

const connect = async (include?: ReadonlyArray<ReadonlyArray<string>>) => {
	const server = await createMcpServer(app, include === undefined ? {} : { include });
	const client = new Client({ name: "test-client", version: "0.0.0" });
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
	cleanups.push(async () => {
		await client.close();
		await server.close();
	});
	return client;
};

describe("generated commands in their consumers", () => {
	it("schema() prints the standalone body and output schemas", async () => {
		const { stdout } = await captureExecute(app, ["schema", "users", "create-user"]);
		const printed = jsonObject(parseJsonText(stdout), "the printed schemas");
		const { properties } = jsonObject(printed.input, "the input schema");
		const inputs = jsonObject(properties, "the input schema's properties");

		expect(inputs["request-body"]).toEqual(body);
		expect(inputs.name).toEqual({ type: "string" });
		expect(printed.output).toEqual(user);
	});

	it("--llms indexes the visible generated commands, not a hidden one", async () => {
		const { stdout } = await captureExecute(app, ["--llms"]);

		expect(stdout).toContain("users create-user");
		expect(stdout).not.toContain("list-users");
	});

	it("skills render the visible generated commands", async () => {
		const outDir = join(mkdtempSync(join(tmpdir(), "crust-openapi-skills-")), "skills");
		cleanups.push(() => rmSync(outDir, { recursive: true, force: true }));
		await writeSkills({ app, outDir });
		const text = readdirSync(outDir, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
			.join("\n");

		expect(text).toContain("users create-user");
		expect(text).not.toContain("list-users");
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
		const server = await createMcpServer(app);
		const client = new Client({ name: "test-client", version: "0.0.0" });
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
		cleanups.push(async () => {
			await client.close();
			await server.close();
		});

		const { tools } = await client.listTools();
		const create = tools.find((tool) => tool.name === "users_create-user");
		const result = await client.callTool({
			name: "users_create-user",
			arguments: { name: "Ada", "request-body": { profile: { bio: "hi" } } },
		});

		// The `api` command is the Extension's, so it is not a tool; the hidden command is left out.
		expect(tools.map((tool) => tool.name)).toEqual(["users_create-user"]);
		expect(create?.inputSchema.properties?.["request-body"]).toEqual(body);
		expect(create?.outputSchema).toEqual(user);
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
		const server = await createMcpServer(
			new Crust("acme").extend(mcp(), keyed.extension).add(...keyed.commands),
		);
		const client = new Client({ name: "test-client", version: "0.0.0" });
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
		cleanups.push(async () => {
			await client.close();
			await server.close();
		});

		const { tools } = await client.listTools();
		expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
			["users_list-users", { readOnlyHint: true }],
		]);
	});

	it("MCP lists api preview only when included, as a tool whose result is the preview", async () => {
		vi.stubGlobal("fetch", () => {
			throw new Error("fetch called");
		});

		const hidden = await (await connect()).listTools();
		const client = await connect([["api", "preview"]]);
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
		const dir = mkdtempSync(join(tmpdir(), "crust-openapi-preview-"));
		cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
		const file = join(dir, "secret.json");
		writeFileSync(file, '{"secret":"file-sentinel"}');
		const client = await connect([["api", "preview"]]);

		const result = await client.callTool({
			name: "api_preview",
			arguments: { target: ["/users"], body: `@${file}` },
		});

		expect(result.isError).toBe(true);
		expect(JSON.stringify(result)).not.toContain("file-sentinel");
	});
});
