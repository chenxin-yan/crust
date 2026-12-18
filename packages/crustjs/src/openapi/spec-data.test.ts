import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { runBuildHooks } from "../../tests/build-hooks.ts";
import { defined, jsonObject } from "../../tests/openapi/helpers.ts";
import { didYouMean, help, json } from "../extensions/index.ts";
import {
	snapshot as snapshotApp,
	run as runApp,
	Crust,
	defineCommand,
	defineContext,
	defineExtension,
} from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import type { GeneratedDefinition } from "./commands.ts";
import { defineApi } from "./define-api.ts";
import type { Api, DefineApiOptions } from "./define-api.ts";
import { operations } from "./operations.ts";

declare module "crustjs" {
	interface CommandExtras {
		/** A command key only this file's `tiers` Extension owns. */
		tier?: string;
	}
}

// A built CLI reads `<dir>/<id>/`: `built.dir` makes this process one, else it runs from source.
// `built.fail` is thrown by every artifact lookup instead.
const built = vi.hoisted(() => ({
	dir: undefined as string | undefined,
	fail: undefined as unknown,
}));
vi.mock("@crustjs/utils/artifacts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@crustjs/utils/artifacts")>();
	return {
		...actual,
		isSourceRun: () => built.dir === undefined && actual.isSourceRun(),
		artifactPath: (name: string) => {
			if (built.fail !== undefined) {
				throw built.fail;
			}
			return built.dir === undefined ? actual.artifactPath(name) : `${built.dir}/${name}`;
		},
	};
});

const ok = (schema?: JsonValue) => ({
	"200": {
		description: "OK",
		content: { "application/json": schema === undefined ? {} : { schema } },
	},
});
const zoneParam = { name: "zone", in: "path", required: true, schema: { type: "string" } };
const spec = {
	openapi: "3.1.0",
	info: { title: "Acme", version: "1" },
	security: [{ token: [] }],
	tags: [
		{ name: "Users", description: "The users" },
		{ name: "dns", description: "DNS" },
	],
	paths: {
		"/users": {
			parameters: [{ $ref: "#/components/parameters/Page" }],
			get: {
				operationId: "listUsers",
				tags: ["Users"],
				summary: "List the users",
				responses: ok({ type: "array", items: { $ref: "#/components/schemas/User" } }),
			},
			post: {
				operationId: "createUser",
				tags: ["Users"],
				summary: "Create a user",
				requestBody: { $ref: "#/components/requestBodies/NewUser" },
				responses: { "201": { $ref: "#/components/responses/User" } },
			},
		},
		"/users/{id}": { $ref: "#/components/pathItems/UserById" },
		"/zones/{zone}/records": {
			get: {
				operationId: "listRecords",
				tags: ["dns"],
				summary: "List the records",
				parameters: [{ $ref: "#/paths/~1users/parameters/0" }, zoneParam],
				responses: ok({ $ref: "#/components/schemas/Zone%20Record" }),
			},
		},
		"/zones/{zone}": {
			get: {
				operationId: "getZone",
				tags: ["dns"],
				summary: "Get a zone",
				parameters: [zoneParam],
				responses: ok({ $ref: "#/components/schemas/Zone%20Record" }),
			},
		},
		"/status": {
			get: { operationId: "status", summary: "The status", security: [], responses: ok() },
		},
		// One operationId for two operations in two groups: both are left out.
		"/a": { get: { operationId: "same", tags: ["dns"], summary: "One", responses: ok() } },
		"/b": { get: { operationId: "same", tags: ["Users"], summary: "Two", responses: ok() } },
	},
	components: {
		parameters: {
			Page: { name: "page", in: "query", schema: { $ref: "#/components/schemas/Page" } },
		},
		schemas: {
			Page: { type: "integer" },
			Named: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
			User: {
				allOf: [
					{ $ref: "#/components/schemas/Named" },
					{ type: "object", properties: { id: { type: "string" } } },
				],
			},
			"Zone Record": { type: "object", properties: { ttl: { $ref: "#/components/schemas/Ttl" } } },
			Ttl: { $ref: "#/components/schemas/Page" },
			Unused: { type: "string", description: "Never reached" },
			// Only an override's output schema reaches it.
			Item: { type: "string" },
		},
		requestBodies: {
			NewUser: {
				required: true,
				content: { "application/json": { schema: { $ref: "#/components/schemas/Named" } } },
			},
		},
		responses: {
			User: {
				description: "The user",
				content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
			},
		},
		pathItems: {
			UserById: {
				get: {
					operationId: "getUser",
					tags: ["Users"],
					summary: "Get a user",
					parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
					responses: { "200": { $ref: "#/components/responses/User" } },
				},
			},
		},
	},
};

let root = "";
let specUrl: URL;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "crust-openapi-data-"));
	specUrl = pathToFileURL(join(root, "acme.openapi.json"));
	writeFileSync(specUrl, JSON.stringify(spec));
	vi.stubGlobal("fetch", async () => Response.json([]));
});
afterEach(() => {
	built.dir = undefined;
	built.fail = undefined;
	vi.unstubAllGlobals();
	rmSync(root, { recursive: true, force: true });
});

const hello = defineCommand("hello", { description: "Says hello" }, (command) =>
	command.action(() => "hello"),
);
const ping = defineCommand("ping", (command) => command.action(() => "pong"));

/** The API with a chain that moves, renames, hides, nests and adds commands, and replaces one. */
function chained(options: Partial<DefineApiOptions> = {}) {
	return defineApi({ spec: specUrl, baseUrl: "https://api.acme.test", ...options })
		.each((op) => (op.id === "listRecords" ? { group: "dns records", name: "list" } : undefined))
		.override({
			getZone: { group: "users", name: "zone" },
			status: { name: "health", hidden: true },
			// The added `users create-user` replaces it.
			createUser: { exclude: true },
		})
		.add(
			"users",
			hello,
			defineCommand("create-user", (command) => command.action(() => "mine")),
		)
		.add("extra", hello)
		.add("", ping);
}

function appOf(
	acme: Pick<Api, "extension"> & { readonly commands: ReadonlyArray<GeneratedDefinition> },
) {
	return new Crust("acme").extend(help(), acme.extension).add(...acme.commands);
}

/** Writes the build hook's files to `built.dir`, which makes this process a built CLI. */
async function ship(app: Parameters<typeof runBuildHooks>[0] = appOf(chained())) {
	const { files, error } = await runBuildHooks(app);
	expect(error).toBeUndefined();
	built.dir = join(root, "built");
	for (const [path, content] of files) {
		mkdirSync(dirname(join(built.dir, path)), { recursive: true });
		writeFileSync(join(built.dir, path), content);
	}
	return files;
}

/** The directory `ship()` wrote the data files to. */
function builtDir() {
	return defined(built.dir, "a built CLI's directory, which ship() sets");
}

/** The JSON object the build wrote to `openapi/<file>`. */
function written(files: ReadonlyMap<string, string>, file: string): JsonObject {
	const text = files.get(`openapi/${file}`);
	if (text === undefined) {
		throw new Error(`Expected the build to write openapi/${file}`);
	}
	return jsonObject(parseJsonText(text), `openapi/${file}`);
}

const tiered = () => chained().override({ status: { tier: "gold" }, listUsers: { tier: "free" } });

const taggedOp = (operationId: string, tag: string) => ({
	operationId,
	tags: [tag],
	summary: operationId,
	responses: ok(),
});
const queryParam = (name: string) => ({ name, in: "query", schema: { type: "string" } });

const withSchemas = () =>
	defineApi({ spec: specUrl, baseUrl: "https://api.acme.test", paginate: () => undefined })
		.each((op) =>
			op.id === "status" ? { outputSchema: { $ref: "#/components/schemas/Unused" } } : undefined,
		)
		.override({
			listRecords: {
				unwrap: (body) => body,
				outputSchema: { type: "array", items: { $ref: "#/components/schemas/Item" } },
			},
		});

const collidingGroups = () =>
	defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).override({
		listUsers: { group: "users" },
		getUser: { group: "Users" },
		getZone: { group: "con" },
	});

const confirmed = () =>
	defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).override({
		status: { confirm: "Check the status?" },
	});

describe("spec data files", () => {
	it("are not written for an app that never reads the commands, also with its own command named like one", async () => {
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		// Like the generated `status`: the same name, description and arguments.
		const status = defineCommand("status", { description: "The status" }, (command) =>
			command.action(() => {}),
		);

		expect(
			await runBuildHooks(new Crust("acme").extend(help(), acme.extension).add(status)),
		).toEqual({ files: new Map([["openapi/spec.json", JSON.stringify(spec)]]) });
	});

	it("are not written when an operation needs a decision: the build fails first", async () => {
		const clash = chained().override({ createUser: { exclude: false } });

		expect(await runBuildHooks(appOf(clash))).toEqual({
			files: new Map(),
			error: expect.stringContaining(
				'POST /users: the command "users create-user" is also a command added to the group "users"',
			),
		});
	});

	it("are an index, root.json and a file per top-level group beside spec.json, the same every build", async () => {
		const files = await runBuildHooks(appOf(chained()));

		expect([...files.files.keys()].toSorted()).toEqual([
			"openapi/groups/g-dns.json",
			"openapi/groups/g-users.json",
			"openapi/index.json",
			"openapi/root.json",
			"openapi/spec.json",
		]);
		expect(written(files.files, "index.json")).toEqual({
			version: 1,
			commands: [
				{
					name: "health",
					meta: { description: "The status", hidden: true },
					operationId: "status",
					file: "root.json",
				},
			],
			groups: [
				{
					name: "users",
					meta: { description: "The users" },
					operationIds: ["listUsers", "getUser", "getZone"],
					file: "groups/g-users.json",
				},
				{
					name: "dns",
					meta: { description: "DNS" },
					operationIds: ["listRecords"],
					file: "groups/g-dns.json",
				},
				{ name: "extra", meta: {}, operationIds: [] },
			],
		});
		expect(await runBuildHooks(appOf(chained()))).toEqual(files);
	});

	it("give each group the operations it holds and every $ref target they reach, at the same pointer", async () => {
		const { files } = await runBuildHooks(appOf(chained()));
		const whole = operations(spec).operations;
		const slice = (file: string) => written(files, file);

		for (const [file, ids] of [
			["groups/g-users.json", ["listUsers", "getUser", "getZone"]],
			["groups/g-dns.json", ["listRecords"]],
			["root.json", ["status"]],
		] as const) {
			const model = operations(slice(file));
			const kept = new Set<string>(ids);
			expect(model.diagnostics).toEqual([]);
			expect(model.operations.filter(({ id }) => kept.has(id))).toEqual(
				whole.filter(({ id }) => kept.has(id)),
			);
		}
		expect(slice("groups/g-dns.json").paths).not.toHaveProperty("/status");
		expect(
			jsonObject(slice("groups/g-users.json").components, "the slice's components").schemas,
		).not.toHaveProperty("Unused");
		expect(slice("root.json")).not.toHaveProperty("components");
	});

	it("copy no target for a JSON Pointer to an array's length into a slice", async () => {
		const lengthResponse = {
			description: "OK",
			content: { "application/json": { schema: { $ref: "#/x-list/length" } } },
		};
		writeFileSync(
			specUrl,
			JSON.stringify({
				openapi: "3.1.0",
				paths: { "/a": { get: { operationId: "a", responses: { "200": lengthResponse } } } },
				"x-list": [1, 2],
			}),
		);
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const { files, error } = await runBuildHooks(appOf(acme));

		expect(error).toBeUndefined();
		// The containers on the way are created before the last key is found missing, as for any.
		expect(written(files, "root.json")["x-list"]).toEqual([]);
	});

	it("give a built CLI the commands of the source run and `api --list`", async () => {
		const source = chained();
		const sourceApp = appOf(source);
		const sourceList = await captureExecute(sourceApp, ["api", "--list"]);
		await ship();
		const builtApi = chained();
		const builtApp = appOf(builtApi);

		expect(await snapshotApp(builtApp)).toEqual(await snapshotApp(sourceApp));
		expect(await captureExecute(builtApp, ["api", "--list"])).toEqual(sourceList);
	});

	it("carry an override's package keys onto the command, from source and in a built CLI", async () => {
		const tiers = defineExtension("tiers").owns("tier");
		const appWith = () => appOf(tiered()).extend(tiers);
		const tierOf = async (app: ReturnType<typeof appWith>) => {
			const { subCommands } = await snapshotApp(app);
			return [
				subCommands.health?.meta.tier,
				subCommands.users?.subCommands["list-users"]?.meta.tier,
			];
		};

		expect(await tierOf(appWith())).toEqual(["gold", "free"]);
		const files = await ship(appWith());
		expect(written(files, "index.json")).toHaveProperty("commands.0.meta", {
			tier: "gold",
			description: "The status",
			hidden: true,
		});
		expect(await tierOf(appWith())).toEqual(["gold", "free"]);
	});

	it("give a built CLI the operations path items with a $ref resolve to, also those their own methods override", async () => {
		writeFileSync(
			specUrl,
			JSON.stringify({
				openapi: "3.1.0",
				paths: {
					"/actual": { get: taggedOp("fetchItem", "g") },
					// Its own GET and parameters win over Base's; Base's POST shows through.
					"/shadow": {
						$ref: "#/components/pathItems/Base",
						parameters: [queryParam("s")],
						get: taggedOp("otherItem", "other"),
					},
					// Two paths through one item, each overriding another method; `twice` shows
					// through both and `both` is also an operation of its own: all four are left out.
					"/x": { $ref: "#/components/pathItems/Shared", get: taggedOp("xGet", "g") },
					"/y": { $ref: "#/components/pathItems/Shared", post: taggedOp("yPost", "other") },
					"/direct": { put: taggedOp("both", "h") },
				},
				components: {
					pathItems: {
						Base: {
							parameters: [queryParam("b")],
							get: taggedOp("fetchItem", "g"),
							post: taggedOp("createItem", "g"),
						},
						Shared: {
							parameters: [queryParam("t")],
							get: taggedOp("sharedGet", "h"),
							post: taggedOp("sharedPost", "h"),
							delete: taggedOp("twice", "h"),
							put: taggedOp("both", "h"),
						},
					},
				},
			}),
		);
		const plain = () => defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const sent = async () => {
			const calls: Array<string> = [];
			vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
				calls.push(`${init.method} ${url.href}`);
				return Response.json([]);
			});
			const app = appOf(plain());
			for (const argv of [
				["g", "fetch-item"],
				["g", "create-item", "--s", "1"],
				["g", "x-get", "--t", "1"],
				["h", "shared-post", "--t", "1"],
				["h", "shared-get", "--t", "1"],
				["other", "item", "--s", "1"],
				["other", "y-post", "--t", "1"],
			]) {
				const result = await captureExecute(app, argv);
				expect({ argv, ...result }).toMatchObject({ argv, exitCode: 0 });
			}
			return { calls, snapshot: await snapshotApp(app) };
		};
		const source = await sent();
		await ship(appOf(plain()));

		expect(source.calls).toContain("GET https://api.acme.test/actual");
		expect(await sent()).toEqual(source);
	});

	it("give a built CLI the output schemas of the chain, also one that $refs what no operation does", async () => {
		const source = await snapshotApp(appOf(withSchemas()));
		await ship(appOf(withSchemas()));
		const builtSnapshot = await snapshotApp(appOf(withSchemas()));

		expect(builtSnapshot).toEqual(source);
		expect(
			defined(builtSnapshot.subCommands.dns, "the dns group").subCommands["list-records"],
		).toMatchObject({
			outputSchema: { type: "array", items: { type: "string" } },
			flags: { paginate: expect.anything() },
		});
		expect(defined(builtSnapshot.subCommands.status, "the status command").outputSchema).toEqual({
			type: "string",
			description: "Never reached",
		});
	});

	it("let a built CLI call a binding only for an operation with an input of its name, as the source run does", async () => {
		const run = async () => {
			const calls: Array<string> = [];
			vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
				calls.push(`${init.method} ${url.href}`);
				return Response.json([]);
			});
			const id = vi.fn(async () => "u1");
			const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).each(() => ({
				bind: { id },
			}));
			const app = appOf(acme);
			const status = await captureExecute(app, ["status"]);
			const called = id.mock.calls.length;
			const user = await captureExecute(app, ["users", "get-user"]);
			return { status, called, user, calledAfter: id.mock.calls.length, calls };
		};
		const source = await run();
		await ship(
			appOf(
				defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).each(() => ({
					bind: { id: async () => "u1" },
				})),
			),
		);

		expect(source).toMatchObject({ called: 0, calledAfter: 1 });
		expect(source.calls).toEqual([
			"GET https://api.acme.test/status",
			"GET https://api.acme.test/users/u1",
		]);
		expect(await run()).toEqual(source);
	});

	it("let a built CLI send a command with `confirm` only through a confirmation handler", async () => {
		await ship(appOf(confirmed().onConfirm(() => {})));
		const calls: Array<string> = [];
		vi.stubGlobal("fetch", async (url: URL) => {
			calls.push(url.href);
			return Response.json([]);
		});

		expect(await captureExecute(appOf(confirmed()), ["status"])).toEqual({
			stdout: "",
			stderr:
				"Error: status: not confirmed: Check the status? The handle has no .onConfirm() handler. Nothing was sent.\n",
			exitCode: 1,
		});
		expect(calls).toEqual([]);
		expect(await captureExecute(appOf(confirmed().onConfirm(() => {})), ["status"])).toMatchObject({
			exitCode: 0,
		});
		expect(calls).toEqual(["https://api.acme.test/status"]);
	});

	it("are read in a built CLI as it needs them: the index at start, a group's file when it runs", async () => {
		await ship();
		for (const file of ["root.json", "groups/g-dns.json", "spec.json"]) {
			rmSync(join(builtDir(), "openapi", file));
		}
		const app = appOf(chained());

		expect(await captureExecute(app, ["--help"])).toMatchObject({ exitCode: 0 });
		expect(await captureExecute(app, ["users", "list-users"])).toEqual({
			stdout: "[]\n",
			stderr: "",
			exitCode: 0,
		});
		expect(await captureExecute(app, ["dns", "records", "list", "z1"])).toEqual({
			stdout: "",
			stderr: `Error: api: the OpenAPI data was not found at "${join(builtDir(), "openapi", "groups", "g-dns.json")}". Run \`crust build\` first, and ship its "openapi" directory with the CLI.\n`,
			exitCode: 1,
		});
	});

	it("send a built CLI's generated commands through the handle's .auth(), with the flags of the Contexts it reads", async () => {
		const profile = defineContext("profile")
			.flags({ profile: { type: "string", description: "Account to use" } })
			.setup(({ flags }) => flags.profile);
		const authed = () =>
			chained()
				.use(profile)
				.auth(async ({ ctx }) => ({ authorization: `Bearer ${await ctx.profile}` }));
		const appWith = (acme: ReturnType<typeof authed>) =>
			new Crust("acme")
				.provide(profile())
				.extend(help(), acme.extension)
				.add(...acme.commands);
		await ship(appWith(authed()));
		const sent: Array<string | null> = [];
		vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
			sent.push(new Headers(init.headers).get("authorization"));
			return Response.json([]);
		});

		const app = appWith(authed());
		expect(await captureExecute(app, ["users", "list-users", "--profile", "work"])).toMatchObject({
			exitCode: 0,
		});
		expect(sent).toEqual(["Bearer work"]);
	});

	it("give api preview the plan of a built CLI's command from its group's file only", async () => {
		await ship();
		for (const file of ["root.json", "groups/g-dns.json", "spec.json"]) {
			rmSync(join(builtDir(), "openapi", file));
		}
		const app = appOf(chained());

		expect(
			await runApp(app, ["api", "preview"], {
				args: { target: ["users", "get-user"], argv: ["u1"] },
			}),
		).toMatchObject({
			status: "completed",
			result: { method: "GET", url: "https://api.acme.test/users/u1", bodyKind: "none" },
		});
		expect(
			await runApp(app, ["api", "preview"], {
				args: { target: ["dns", "records", "list"], argv: ["z1"] },
			}),
		).toMatchObject({
			status: "failed",
			error: { message: expect.stringContaining("g-dns.json") },
		});
	});

	it("give api preview in a built CLI the index and the target's group file only", async () => {
		await ship();
		const fs = process.getBuiltinModule("node:fs");
		const read = vi.spyOn(fs, "readFileSync");
		const reads = () =>
			read.mock.calls.flatMap(([file]) =>
				typeof file === "string" && file.startsWith(builtDir())
					? [file.slice(join(builtDir(), "openapi").length + 1)]
					: [],
			);
		try {
			const targets: Array<[string, ...Array<string>]> = [
				["users", "get-user"],
				["more", "users", "get-user"],
			];
			for (const target of targets) {
				read.mockClear();
				// A fresh app, which reads what it needs from the start; it adds the commands below `more` too.
				const acme = chained();
				const app = appOf(acme).add(
					defineCommand("more", (command) => command.add(...acme.commands)),
				);
				expect(
					await runApp(app, ["api", "preview"], { args: { target, argv: ["u1"] } }),
				).toMatchObject({ status: "completed" });
				expect(reads()).toEqual(["index.json", "groups/g-users.json"]);
			}
		} finally {
			read.mockRestore();
		}
	});

	it("fail a command whose file lacks its operation, as one from another build does", async () => {
		await ship();
		writeFileSync(
			join(builtDir(), "openapi", "groups", "g-dns.json"),
			JSON.stringify({ openapi: "3.1.0", paths: {} }),
		);

		expect(await captureExecute(appOf(chained()), ["dns", "records", "list", "z1"])).toEqual({
			stdout: "",
			stderr:
				'Error: api: the OpenAPI data "groups/g-dns.json" has no operation "listRecords": its "openapi" directory comes from another build. Ship the one `crust build` wrote with this CLI.\n',
			exitCode: 1,
		});
	});

	it("are one spec.json for every command when the slices would total more than twice the spec", async () => {
		// Every group reaches the one large schema.
		const shared = { $ref: "#/components/schemas/Big" };
		const dense = {
			openapi: "3.1.0",
			paths: Object.fromEntries(
				["a", "b", "c"].map((tag) => [
					`/${tag}`,
					{ get: { operationId: `get-${tag}`, tags: [tag], summary: tag, responses: ok(shared) } },
				]),
			),
			components: { schemas: { Big: { type: "object", description: "x".repeat(1000) } } },
		};
		writeFileSync(specUrl, JSON.stringify(dense));
		const plain = () => defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const files = await ship(appOf(plain()));

		expect([...files.keys()].toSorted()).toEqual(["openapi/index.json", "openapi/spec.json"]);
		expect(written(files, "index.json").groups).toMatchObject(
			["a", "b", "c"].map((name) => ({ name, file: "spec.json" })),
		);
		expect(await captureExecute(appOf(plain()), ["b", "get-b"])).toMatchObject({
			stdout: "[]\n",
			exitCode: 0,
		});
	});

	it("compare the bytes they write, not characters, against twice the spec", async () => {
		// Each slice holds the shared non-ASCII description: fewer than twice the spec's characters, more than twice its bytes.
		const wide = {
			openapi: "3.1.0",
			info: { title: "Acme", version: "1", description: "x".repeat(3500) },
			paths: Object.fromEntries(
				["a", "b", "c"].map((tag) => [
					`/${tag}`,
					{
						get: {
							operationId: `get-${tag}`,
							tags: [tag],
							summary: tag,
							responses: ok({ $ref: "#/components/schemas/Wide" }),
						},
					},
				]),
			),
			components: { schemas: { Wide: { type: "string", description: "漢".repeat(3000) } } },
		};
		writeFileSync(specUrl, JSON.stringify(wide));
		const { files } = await runBuildHooks(
			appOf(defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" })),
		);

		expect([...files.keys()].toSorted()).toEqual(["openapi/index.json", "openapi/spec.json"]);
	});

	it("keep the groups in the order the commands first name them, not in file name order", async () => {
		const { files } = await runBuildHooks(appOf(chained()));

		expect([...files.keys()].filter((path) => path.includes("/groups/"))).toEqual([
			"openapi/groups/g-users.json",
			"openapi/groups/g-dns.json",
		]);
	});

	it("name a long group's file within file system limits", async () => {
		const long = "a".repeat(300);
		const named = () =>
			defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).override({
				listUsers: { group: long },
				getUser: { group: `${long}b` },
			});
		const files = await ship(appOf(named()));
		const groupFiles = [...files.keys()].filter((path) => path.includes("/groups/"));

		expect(
			groupFiles.every((path) => defined(path.split("/").at(-1), "a file name").length <= 100),
		).toBe(true);
		expect(new Set(groupFiles).size).toBe(4);
		expect(await captureExecute(appOf(named()), [long, "list-users"])).toMatchObject({
			exitCode: 0,
		});
		expect(await captureExecute(appOf(named()), [`${long}b`, "get-user", "1"])).toMatchObject({
			exitCode: 0,
		});
	});

	it("name group files so no Windows device name or names that differ only in case collide", async () => {
		const files = await ship(appOf(collidingGroups()));
		const app = appOf(collidingGroups());

		expect([...files.keys()].filter((path) => path.includes("/groups/")).toSorted()).toEqual([
			"openapi/groups/g-con.json",
			"openapi/groups/g-dns.json",
			"openapi/groups/g-users.2.json",
			"openapi/groups/g-users.json",
		]);
		expect(written(files, "index.json").groups).toContainEqual(
			expect.objectContaining({ name: "Users", file: "groups/g-users.json" }),
		);
		expect(await captureExecute(app, ["users", "list-users"])).toMatchObject({ exitCode: 0 });
		expect(await captureExecute(app, ["Users", "get-user", "1"])).toMatchObject({ exitCode: 0 });
	});

	it("are written for the commands in the app, or only spec.json for an app without them", async () => {
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const nested = new Crust("acme")
			.extend(acme.extension)
			.add(defineCommand("cloud", (command) => command.add(...acme.commands)));

		expect([
			...(await runBuildHooks(new Crust("acme").extend(acme.extension))).files.keys(),
		]).toEqual(["openapi/spec.json"]);
		expect((await runBuildHooks(nested)).files.has("openapi/index.json")).toBe(true);
	});

	it("fail the build when the app's generated commands are not the handle's", async () => {
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const another =
			'Extension "crust:openapi" build failed: defineApi: the app\'s generated commands are those of another handle of this API; take `extension` and `commands` from the same handle, and add `commands` whole (`exclude` an operation to leave it out)';
		// Another handle's commands, renamed, described or hidden differently.
		for (const other of [
			acme.override({ listUsers: { name: "all" } }),
			acme.override({ listUsers: { description: "Changed" } }),
			acme.override({ getUser: { hidden: true } }),
		]) {
			expect(
				await runBuildHooks(new Crust("acme").extend(acme.extension).add(...other.commands)),
			).toEqual({ files: new Map(), error: another });
		}
		// Only the root command `status` of this handle's.
		expect(
			(
				await runBuildHooks(
					new Crust("acme")
						.extend(acme.extension)
						.add(defined(acme.commands[0], "the handle's first command")),
				)
			).error,
		).toContain('missing or different "users list-users", "users create-user"');
		// With this handle's commands read, a handle that differs only in a package key, either way.
		expect(acme.commands).toHaveLength(3);
		const keyed = acme.override({ status: { tier: "gold" } });
		const tiers = defineExtension("tiers").owns("tier");
		for (const [extension, commands] of [
			[acme.extension, keyed.commands],
			[keyed.extension, acme.commands],
		] as const) {
			expect(
				(
					await runBuildHooks(
						new Crust("acme")
							.extend(extension)
							.extend(tiers)
							.add(...commands),
					)
				).error,
			).toContain('missing or different "status"');
		}
		// An Extension's section on a generated command is no difference.
		const notes = defineExtension("notes").sections(() => [
			{ command: ["status"], title: "Notes", body: "Read the status page first." },
		]);
		expect(
			(await runBuildHooks(new Crust("acme").extend(acme.extension, notes).add(...acme.commands)))
				.error,
		).toBeUndefined();
	});

	it("fail the build when the app holds another handle's commands and none of this one's", async () => {
		writeFileSync(
			specUrl,
			JSON.stringify({
				openapi: "3.1.0",
				paths: { "/x": { get: { operationId: "getX", summary: "X", responses: ok() } } },
			}),
		);
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const renamed = acme.override({ getX: { name: "changed" } });

		expect(
			(await runBuildHooks(new Crust("acme").extend(acme.extension).add(...renamed.commands)))
				.error,
		).toBe(
			'Extension "crust:openapi" build failed: defineApi: the app\'s generated commands are those of another handle of this API; take `extension` and `commands` from the same handle, and add `commands` whole (`exclude` an operation to leave it out)',
		);
		// Its own app builds.
		expect(
			(await runBuildHooks(new Crust("acme").extend(renamed.extension).add(...renamed.commands)))
				.error,
		).toBeUndefined();
	});

	it("fail the build and a source run when the app holds another handle's commands and this one generates none", async () => {
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const none = acme.each(() => ({ exclude: true }));
		const mixed = new Crust("acme").extend(none.extension).add(...acme.commands);

		expect((await runBuildHooks(mixed)).error).toBe(
			'Extension "crust:openapi" build failed: defineApi: the app\'s generated commands are those of another handle of this API; take `extension` and `commands` from the same handle, and add `commands` whole (`exclude` an operation to leave it out)',
		);
		expect(await captureExecute(mixed, ["users", "list-users"])).toMatchObject({ exitCode: 1 });
		// Its own app, without generated commands, builds.
		expect(
			(await runBuildHooks(new Crust("acme").extend(none.extension).add(...none.commands))).error,
		).toBeUndefined();
	});

	it("fail a source run whose app holds generated commands of another chain of the API", async () => {
		const acme = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" });
		const renamed = acme.override({ listUsers: { name: "all" } });
		const mixed = new Crust("acme").extend(acme.extension).add(...renamed.commands);

		expect(await captureExecute(mixed, ["users", "all"])).toEqual({
			stdout: "",
			stderr:
				"Error: defineApi: the app holds generated commands of another chain of this API; take `extension` and `commands` from the same handle, and add `commands` whole (`exclude` an operation to leave it out)\n",
			exitCode: 1,
		});
		// Two apps, each with one handle's Extension and commands, are fine.
		const first = new Crust("acme").extend(acme.extension).add(...acme.commands);
		const second = new Crust("acme").extend(renamed.extension).add(...renamed.commands);
		expect(await captureExecute(first, ["users", "list-users"])).toMatchObject({ exitCode: 0 });
		expect(await captureExecute(second, ["users", "all"])).toMatchObject({ exitCode: 0 });
	});

	it("let two handles that share added commands each run and build with its own", async () => {
		const a = defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).add("", hello);
		const b = a.override({ listUsers: { name: "other" } });
		const first = new Crust("acme").extend(a.extension).add(...a.commands);
		const second = new Crust("acme").extend(b.extension).add(...b.commands);

		expect(await captureExecute(first, ["hello"])).toMatchObject({ exitCode: 0 });
		expect(await captureExecute(second, ["hello"])).toMatchObject({ exitCode: 0 });
		expect((await runBuildHooks(first)).error).toBeUndefined();
		expect((await runBuildHooks(second)).error).toBeUndefined();
		// Paired wrongly, the generated commands still give it away.
		const mixed = new Crust("acme").extend(a.extension).add(...b.commands);
		expect(await captureExecute(mixed, ["hello"])).toMatchObject({ exitCode: 1 });
	});

	it.each([
		["not an index", JSON.stringify({ commands: [] }), "is not an index"],
		[
			"an index of another layout",
			JSON.stringify({ version: 2, commands: [], groups: [] }),
			"is not an index",
		],
		[
			"a group without operations",
			JSON.stringify({ version: 1, commands: [], groups: [{ name: "x" }] }),
			"is not an index",
		],
		["not JSON", "{", "cannot read the OpenAPI document"],
	])(
		"fail every invocation of a built CLI whose index is %s, naming it",
		async (_, text, problem) => {
			built.dir = join(root, "corrupt");
			mkdirSync(join(built.dir, "openapi"), { recursive: true });
			writeFileSync(join(built.dir, "openapi", "index.json"), text);
			const acme = chained();
			const app = appOf(acme);

			// Without the commands, a generated command's name is a usage error (2) the hook still explains.
			for (const [argv, code] of [
				[["--help"], 1],
				[["users", "list-users"], 2],
			] as const) {
				const { stdout, stderr, exitCode } = await captureExecute(app, argv);
				expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: code });
				expect(stderr).toContain(problem);
				expect(stderr).toContain(join(built.dir, "openapi", "index.json"));
			}
		},
	);

	it("fail every invocation of a built CLI whose index read throws a non-Error, with its text", async () => {
		built.dir = join(root, "throwing");
		const acme = chained();
		built.fail = "bad index";
		const app = appOf(acme);

		for (const [argv, exitCode] of [
			[["--help"], 1],
			[["users", "list-users"], 2],
		] as const) {
			expect(await captureExecute(app, argv)).toEqual({
				stdout: "",
				stderr: "Error: bad index\n",
				exitCode,
			});
		}
	});

	it("fail every invocation of a built CLI without its index with why, and no stack", async () => {
		built.dir = join(root, "not-built");
		const missing = `Error: api: the OpenAPI data was not found at "${join(built.dir, "openapi", "index.json")}". Run \`crust build\` first, and ship its "openapi" directory with the CLI.`;
		const acme = chained();
		const app = new Crust("acme")
			.extend(help(), acme.extension, didYouMean())
			.add(...acme.commands);

		for (const [argv, exitCode] of [
			[["--help"], 1],
			[["ping"], 2],
			[["users", "list-users"], 2],
			[["--nope"], 2],
		] as const) {
			expect(await captureExecute(app, argv)).toEqual({
				stdout: "",
				stderr: `${missing}\n`,
				exitCode,
			});
		}
		// Whatever the `.extend()` order, and through a Renderer too: the error carries why.
		const late = chained();
		const lateApp = new Crust("acme")
			.extend(didYouMean(), json(), late.extension)
			.add(...late.commands);
		expect(await captureExecute(lateApp, ["users", "list-users"])).toEqual({
			stdout: "",
			stderr: `${missing}\n`,
			exitCode: 2,
		});
		const asJson = await captureExecute(lateApp, ["users", "list-users", "--json"]);
		expect(JSON.parse(asJson.stderr)).toMatchObject({
			code: "COMMAND_NOT_FOUND",
			message: missing.slice("Error: ".length),
		});
		expect(asJson.exitCode).toBe(2);
		// Listed before help(), it prints why in place of the help a mistyped flag shows with --help.
		const first = chained();
		const firstApp = new Crust("acme")
			.extend(first.extension, help(), json())
			.add(...first.commands);
		expect(await captureExecute(firstApp, ["--bogus", "--help"])).toEqual({
			stdout: "",
			stderr: `${missing}\n`,
			exitCode: 2,
		});
		const helpAsJson = await captureExecute(firstApp, ["--bogus", "--help", "--json"]);
		expect(JSON.parse(helpAsJson.stderr)).toMatchObject({
			code: "PARSE",
			message: missing.slice("Error: ".length),
		});
		expect(helpAsJson.exitCode).toBe(2);
	});

	it("print why for an error whose message cannot be written, and run the onError hooks after it", async () => {
		built.dir = join(root, "not-built");
		const missing = `Error: api: the OpenAPI data was not found at "${join(built.dir, "openapi", "index.json")}". Run \`crust build\` first, and ship its "openapi" directory with the CLI.`;
		// A DOMException's `message` is a getter without a setter, as a timed-out fetch() rejects with.
		for (const failure of [
			new DOMException("timed out", "TimeoutError"),
			Object.freeze(new Error("frozen")),
		]) {
			const seen: Array<unknown> = [];
			const failing = defineExtension("failing").setup(() => {
				throw failure;
			});
			const probe = defineExtension("probe").onError((error) => void seen.push(error));
			const acme = chained();
			const app = new Crust("acme").extend(failing, acme.extension, probe).add(
				...acme.commands,
				defineCommand("ping", (cmd) => cmd.action(() => "pong")),
			);

			expect(await captureExecute(app, ["ping"])).toEqual({
				stdout: "",
				stderr: `${missing}\n`,
				exitCode: 1,
			});
			expect(seen).toEqual([failure]);
		}
		// A selected Renderer prints the error itself: a DOMException takes why as its own `message`.
		const timedOut = new DOMException("timed out", "TimeoutError");
		const failing = defineExtension("failing").setup(() => {
			throw timedOut;
		});
		const acme = chained();
		const app = new Crust("acme").extend(failing, json(), acme.extension).add(
			...acme.commands,
			defineCommand("ping", (cmd) => cmd.action(() => "pong")),
		);
		const asJson = await captureExecute(app, ["ping", "--json"]);
		expect(JSON.parse(asJson.stderr)).toMatchObject({ message: missing.slice("Error: ".length) });
		expect(asJson.exitCode).toBe(1);
	});
});

const bareOp = (operationId: string) => ({ operationId, responses: ok() });

describe("indexed operations", () => {
	it("applies .each() only to the selected root operation, even behind a path item $ref", async () => {
		const behindRef = {
			openapi: "3.1.0",
			paths: {
				"/users": { $ref: "#/components/pathItems/Users" },
				"/teams": { get: bareOp("listTeams") },
			},
			components: {
				pathItems: { Users: { get: bareOp("listUsers"), post: bareOp("createUser") } },
			},
		};

		writeFileSync(specUrl, JSON.stringify(behindRef));
		const each = vi.fn(() => undefined);
		const api = () => defineApi({ spec: specUrl, baseUrl: "https://api.acme.test" }).each(each);
		await ship(appOf(api()));
		each.mockClear();

		expect(await captureExecute(appOf(api()), ["list-users"])).toMatchObject({ exitCode: 0 });
		expect(each).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "listUsers" }));
	});
});
