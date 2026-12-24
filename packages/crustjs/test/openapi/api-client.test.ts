import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it, vi } from "vite-plus/test";

import { defineCommand, defineContext, run, snapshot } from "../../src/index.ts";
import { apiClient, bearerAuth } from "../../src/openapi/index.ts";
import { runBuildHooks } from "../support/build-hooks.ts";

const baseUrl = "https://api.example.com/v1";
const spec = {
	openapi: "3.1.0",
	paths: {
		"/users/{id}": {
			parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
			get: {
				operationId: "getUser",
				responses: { "200": { content: { "application/json": {} } } },
			},
		},
	},
};

describe("apiClient()", () => {
	it("ships only the pinned JSONC document as JSON, without adding commands", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-api-client-"));
		try {
			const file = pathToFileURL(join(dir, "users.openapi.jsonc"));
			const client = apiClient({ spec: file, id: "users", baseUrl });
			const app = defineCommand("tool").extend(client);
			// Neither registration nor the snapshot reads the document.
			expect((await snapshot(app)).subCommands).toEqual({});
			await writeFile(file, `// Pinned\n${JSON.stringify(spec)}`);
			expect(await runBuildHooks(app)).toEqual({
				files: new Map([["users/spec.json", JSON.stringify(spec)]]),
			});
			const invalid = apiClient({ spec: file, id: "users/v1", baseUrl });
			expect((await runBuildHooks(defineCommand("tool").extend(invalid))).error).toContain(
				"`id` must be a single directory name",
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("resolves auth per invocation, passing the signal but not credentials across origins", async () => {
		const profile = defineContext("profile")
			.flags({ profile: { type: "string", description: "Account to use" } })
			.setup(({ flags }) => flags.profile);
		const sent: Array<[string, string | null]> = [];
		const { signal } = new AbortController();
		const client = apiClient({
			spec,
			baseUrl,
			use: [profile],
			auth: bearerAuth(async ({ ctx }) => ({ value: (await ctx.profile) ?? "default" })),
			fetch: async (url, init) => {
				expect(init.signal).toBe(signal);
				sent.push([url.href, new Headers(init.headers).get("authorization")]);
				return url.origin === "https://api.example.com"
					? Response.redirect("https://other.example.com/user")
					: Response.json({ name: "Ada" });
			},
		});
		const app = defineCommand("tool")
			.provide(profile())
			.extend(client)
			.add(
				defineCommand("me")
					.use(client)
					.action(async ({ ctx }) => (await ctx.api).call("getUser", { path: { id: "42" } })),
			);
		expect(await runBuildHooks(app)).toEqual({ files: new Map() });
		for (const name of ["work", "home"]) {
			expect(await run(app, ["me"], { flags: { profile: name } }, { signal })).toMatchObject({
				status: "completed",
				result: { name: "Ada" },
			});
		}
		expect(sent).toEqual([
			[`${baseUrl}/users/42`, "Bearer work"],
			["https://other.example.com/user", null],
			[`${baseUrl}/users/42`, "Bearer home"],
			["https://other.example.com/user", null],
		]);
	});

	it("indexes paths once and reads only the request details of distinct operations", async () => {
		const schema = vi.fn(() => ({ type: "string" }));
		const indexed: Array<string> = [];
		const modeled: Array<string> = [];
		const operation = (id: string) => ({
			get operationId() {
				indexed.push(id);
				return id;
			},
			get responses() {
				modeled.push(id);
				return {
					"200": {
						description: "OK",
						content: {
							"application/json": {
								get schema() {
									return schema();
								},
							},
						},
					},
				};
			},
		});
		const client = apiClient({
			spec: {
				openapi: "3.1.0",
				paths: {
					"/users/{id}": { $ref: "#/components/pathItems/user" },
					"/status": { get: operation("status") },
					"/unused": { get: operation("unused") },
				},
				components: {
					pathItems: { user: { ...spec.paths["/users/{id}"], get: operation("user") } },
				},
			},
			baseUrl,
			fetch: async (url) => Response.json(url.pathname),
		});
		const app = defineCommand("tool")
			.extend(client)
			.use(client)
			.action(async ({ ctx }) => {
				const api = await ctx.api;
				return [
					await api.call("user", { path: { id: "1" } }),
					await api.call("status"),
					await api.call("user", { path: { id: "2" } }),
				];
			});
		expect(await run(app, [])).toMatchObject({
			status: "completed",
			result: ["/v1/users/1", "/v1/status", "/v1/users/2"],
		});
		expect(indexed).toEqual(["user", "status", "unused"]);
		expect(modeled).toEqual(["user", "status"]);
		expect(schema).not.toHaveBeenCalled();
	});

	it("does not call an operation in an unsupported document", async () => {
		const fetch = vi.fn(async () => Response.json({}));
		const client = apiClient({ spec: { swagger: "2.0", paths: spec.paths }, baseUrl, fetch });
		const app = defineCommand("tool")
			.extend(client)
			.use(client)
			.action(async ({ ctx }) => (await ctx.api).call("getUser", { path: { id: "1" } }));

		expect(await run(app, [])).toMatchObject({
			status: "failed",
			error: new Error('api: no operation "getUser" in the OpenAPI document'),
		});
		expect(fetch).not.toHaveBeenCalled();
	});

	it("rejects an unknown operation and invalid input before auth or fetch", async () => {
		const auth = vi.fn(() => ({ authorization: "test" }));
		const fetch = vi.fn(async () => Response.json({}));
		const client = apiClient({ spec, baseUrl, auth, fetch });
		const app = defineCommand("tool")
			.extend(client)
			.add(
				defineCommand("check")
					.use(client)
					.action(async ({ ctx }) => {
						const api = await ctx.api;
						await expect(api.call("notFound")).rejects.toThrow('no operation "notFound"');
						await expect(api.call("getUser")).rejects.toMatchObject({ code: "VALIDATION" });
					}),
			);
		expect((await run(app, ["check"])).status).toBe("completed");
		expect(auth).not.toHaveBeenCalled();
		expect(fetch).not.toHaveBeenCalled();
	});
});
