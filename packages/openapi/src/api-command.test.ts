import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { run as runApp, Crust, CrustError, defineCommand, defineExtension } from "@crustjs/core";
import { json } from "@crustjs/extensions";
import { captureExecute } from "@crustjs/testing";
import { artifactPath } from "@crustjs/utils/artifacts";
import { parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { runBuildHooks } from "../../crust/tests/build-hooks.ts";
import { jsonObject, portOf } from "../tests/helpers.ts";
import { fetchNextPage } from "./client.ts";
import type { ApiAuth } from "./client.ts";
import { defineApi } from "./define-api.ts";
import type { DefineApiOptions } from "./define-api.ts";
import { ApiResponseError } from "./request.ts";

const spec = {
	openapi: "3.1.0",
	paths: {
		"/users": {
			get: { operationId: "listUsers", summary: "List users" },
			post: {
				operationId: "createUser",
				requestBody: {
					content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
				},
			},
		},
		"/users/{id}": {
			parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
			get: { operationId: "getUser" },
			delete: {},
		},
		"/teams": { $ref: "#/components/pathItems/Teams" },
	},
	components: {
		pathItems: {
			Teams: { get: { operationId: "listTeams", summary: "List teams" } },
		},
		schemas: {
			User: {
				type: "object",
				properties: {
					name: { $ref: "#/components/schemas/Name", description: "Display name" },
					friends: { type: "array", items: { $ref: "#/components/schemas/User" } },
					nick: { $ref: "#%2Fcomponents%2Fschemas%2FName" },
					tag: { $ref: "#Tag" },
				},
			},
			Name: { type: "string", minLength: 1 },
		},
	},
};

interface FetchCall {
	url: string;
	method: string;
	headers: Record<string, string>;
	body: string | undefined;
	signal: AbortSignal | undefined;
}

/** Stubs `fetch` with `respond`, recording each call. */
function stubFetch(
	respond: (call: FetchCall) => Response = () => new Response("{}"),
): Array<FetchCall> {
	const calls: Array<FetchCall> = [];
	vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
		const call: FetchCall = {
			url: url.href,
			method: init.method ?? "GET",
			headers: Object.fromEntries(new Headers(init.headers)),
			body:
				init.body === undefined
					? undefined
					: typeof init.body === "string"
						? init.body
						: await new Response(init.body).text(),
			signal: init.signal ?? undefined,
		};
		calls.push(call);
		return respond(call);
	});
	return calls;
}

type BuildOptions = Partial<DefineApiOptions> & { readonly auth?: ApiAuth | undefined };

function buildApi({
	auth = () => ({ authorization: "Bearer secret" }),
	...options
}: BuildOptions = {}) {
	return defineApi({ spec, baseUrl: "https://api.example.com/v1/", ...options }).auth(auth);
}

function buildApp(options: BuildOptions = {}) {
	return new Crust("tool").extend(buildApi(options).extension);
}

/** A real HTTP server on a free local port, so `fetch()` follows redirects for real. */
async function listen(handler: RequestListener) {
	const server = createServer(handler).listen(0, "127.0.0.1");
	await once(server, "listening");
	return {
		url: `http://127.0.0.1:${portOf(server)}`,
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
}

/** The JSON object of a page, as a `paginate` function reads it. */
async function pageOf(response: Response) {
	return jsonObject(parseJsonText(await response.text()), "the page");
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("api --list and --spec", () => {
	it("lists one line per operation without network access", async () => {
		const calls = stubFetch();
		const { stdout, exitCode } = await captureExecute(buildApp(), ["api", "--list"]);

		expect(exitCode).toBe(0);
		expect(stdout.split("\n")).toEqual([
			"GET /users listUsers List users",
			"POST /users createUser",
			"GET /users/{id} getUser",
			"DELETE /users/{id}",
			"GET /teams listTeams List teams",
			"",
		]);
		expect(calls).toEqual([]);
	});

	it.each([
		["--list", "/users"],
		["--list", "-X", "DELETE"],
		["--list", "-F", "a=1"],
		["--list", "--paginate"],
		["--spec", "getUser", "-H", "X-Trace: 1"],
		["--spec", "getUser", "--body", "{}"],
	])("rejects api %s with a path or request flags as a usage error", async (...argv) => {
		const calls = stubFetch();
		const browse = argv[0].slice(2);
		const { stdout, stderr, exitCode } = await captureExecute(buildApp(), ["api", ...argv]);

		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 2 });
		expect(stderr).toContain(
			`--${browse} sends no request: leave out the path, -X, -H, -F, --body and --paginate.`,
		);
		expect(calls).toEqual([]);
	});

	it.each([
		["--list", "--spec", "getUser"],
		["--spec", "getUser", "--list"],
	])("rejects api %s %s %s as a usage error", async (...argv) => {
		const calls = stubFetch();
		const { stdout, stderr, exitCode } = await captureExecute(buildApp(), ["api", ...argv]);

		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 2 });
		expect(stderr).toContain("Flags --list and --spec cannot be used together");
		expect(calls).toEqual([]);
	});

	it("prints an operation by operationId with $refs used once inlined (URI-encoded too), recursive ones under $refs, and non-pointer fragments kept", async () => {
		const { stdout, exitCode } = await captureExecute(buildApp(), ["api", "--spec", "createUser"]);

		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout)).toEqual({
			method: "POST",
			path: "/users",
			operationId: "createUser",
			requestBody: {
				content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
			},
			$refs: {
				"#/components/schemas/User": {
					type: "object",
					properties: {
						name: { type: "string", minLength: 1, description: "Display name" },
						friends: { type: "array", items: { $ref: "#/components/schemas/User" } },
						nick: { type: "string", minLength: 1 },
						tag: { $ref: "#Tag" },
					},
				},
			},
		});
	});

	it("writes each shared $ref target once, so a deep diamond-shaped schema graph stays small", async () => {
		const depth = 40;
		const schemas: JsonObject = { S0: { type: "string" } };
		for (let i = 1; i <= depth; i++) {
			const previous = { $ref: `#/components/schemas/S${i - 1}` };
			schemas[`S${i}`] = {
				type: "object",
				properties: {
					left: previous,
					right: previous,
					self: { $ref: `#/components/schemas/S${i}` },
				},
			};
		}
		const app = buildApp({
			spec: {
				paths: {
					"/d": { get: { operationId: "d", schema: { $ref: `#/components/schemas/S${depth}` } } },
				},
				components: { schemas },
			},
		});
		const { stdout, exitCode } = await captureExecute(app, ["api", "--spec", "d"]);

		expect(exitCode).toBe(0);
		// Inlining every use would print 2^40 copies of S0.
		expect(stdout.length).toBeLessThan(20_000);
		const { $refs, ...operation } = jsonObject(parseJsonText(stdout), "the printed operation");
		expect(operation).toEqual({
			method: "GET",
			path: "/d",
			operationId: "d",
			schema: { $ref: `#/components/schemas/S${depth}` },
		});
		const refs = jsonObject($refs, "the printed $refs");
		expect(Object.keys(refs)).toHaveLength(depth + 1);
		expect(refs["#/components/schemas/S1"]).toEqual(schemas.S1);
		expect(refs["#/components/schemas/S0"]).toEqual(schemas.S0);
	});

	it("prints an operation's method, path, and the path item's parameters, which the operation's override by name and in", async () => {
		const app = buildApp({
			spec: {
				paths: {
					"/pets/{petId}": {
						parameters: [
							{ name: "petId", in: "path", required: true },
							{ $ref: "#/components/parameters/RequestId" },
							{ name: "limit", in: "header" },
						],
						get: {
							operationId: "getPet",
							parameters: [
								{ name: "X-Request-Id", in: "header", description: "Overridden" },
								{ name: "limit", in: "query" },
							],
						},
					},
				},
				components: { parameters: { RequestId: { name: "X-Request-Id", in: "header" } } },
			},
		});
		const { stdout } = await captureExecute(app, ["api", "--spec", "getPet"]);

		expect(JSON.parse(stdout)).toEqual({
			method: "GET",
			path: "/pets/{petId}",
			operationId: "getPet",
			parameters: [
				{ name: "petId", in: "path", required: true },
				{ name: "limit", in: "header" },
				{ name: "X-Request-Id", in: "header", description: "Overridden" },
				{ name: "limit", in: "query" },
			],
		});
	});

	it("fails for an operationId several operations share, naming them", async () => {
		const app = buildApp({
			spec: {
				paths: { "/a": { get: { operationId: "dup" }, post: { operationId: "dup" } } },
			},
		});

		expect(await captureExecute(app, ["api", "--spec", "dup"])).toEqual({
			stdout: "",
			stderr:
				'Error: The operationId "dup" is ambiguous in the OpenAPI spec (GET /a, POST /a): pass a path instead\n',
			exitCode: 1,
		});
	});

	it("prints a path item by path, including its shared parameters", async () => {
		const { stdout } = await captureExecute(buildApp(), ["api", "--spec", "/users/{id}"]);

		expect(JSON.parse(stdout)).toEqual(spec.paths["/users/{id}"]);
	});

	it("skips x-* extensions of the Paths Object, whatever their value", async () => {
		const app = buildApp({
			spec: {
				paths: {
					"/users": { get: { operationId: "users" } },
					"x-note": null,
					"x-meta": { get: { operationId: "fake" } },
				},
			},
		});

		expect((await captureExecute(app, ["api", "--list"])).stdout).toBe("GET /users users\n");
		expect((await captureExecute(app, ["api", "--spec", "users"])).stdout).toBe(
			'{"method":"GET","path":"/users","operationId":"users"}\n',
		);
		for (const target of ["fake", "x-meta"]) {
			expect(await captureExecute(app, ["api", "--spec", target])).toMatchObject({
				stderr: `Error: No operation or path "${target}" in the OpenAPI spec\n`,
				exitCode: 1,
			});
		}
	});

	it("reads only the own paths of an in-memory spec, not inherited ones", async () => {
		const app = buildApp({
			spec: { paths: { __proto__: { "/ghost": { get: { operationId: "ghost" } } } } },
		});

		expect((await captureExecute(app, ["api", "--list"])).stdout).toBe("");
		for (const target of ["/ghost", "ghost"]) {
			expect(await captureExecute(app, ["api", "--spec", target])).toMatchObject({
				stderr: `Error: No operation or path "${target}" in the OpenAPI spec\n`,
				exitCode: 1,
			});
		}
	});
});

describe("api --list and --spec on malformed documents", () => {
	it("resolves no JSON Pointer to an array's length", async () => {
		const app = buildApp({
			spec: {
				paths: { "/a": { get: { operationId: "a", schema: { $ref: "#/x-list/length" } } } },
				"x-list": [1, 2],
			},
		});

		expect((await captureExecute(app, ["api", "--spec", "a"])).stdout).toBe(
			'{"method":"GET","path":"/a","operationId":"a","schema":{"$ref":"#/x-list/length"}}\n',
		);
	});

	it("lists no operation that is an array", async () => {
		const app = buildApp({
			spec: { paths: { "/a": { get: [], post: { operationId: "make" } } } },
		});

		expect((await captureExecute(app, ["api", "--list"])).stdout).toBe("POST /a make\n");
	});

	it("reads paths that are not an object as none", async () => {
		for (const paths of [["/a"], "/a", 1, null]) {
			// As any object: a spec's own type says `paths` is an object.
			const malformed: JsonObject = { paths };
			const app = buildApp({ spec: malformed });

			expect((await captureExecute(app, ["api", "--list"])).stdout).toBe("");
			expect(await captureExecute(app, ["api", "--spec", "/a"])).toMatchObject({
				stderr: 'Error: No operation or path "/a" in the OpenAPI spec\n',
				exitCode: 1,
			});
		}
	});

	it("writes a path item that is an array with its items as index keys beside $refs", async () => {
		const app = buildApp({
			spec: {
				paths: { "/a": [{ $ref: "#/components/schemas/S" }, { $ref: "#/components/schemas/S" }] },
				components: { schemas: { S: { type: "string" } } },
			},
		});

		expect(JSON.parse((await captureExecute(app, ["api", "--spec", "/a"])).stdout)).toEqual({
			0: { $ref: "#/components/schemas/S" },
			1: { $ref: "#/components/schemas/S" },
			$refs: { "#/components/schemas/S": { type: "string" } },
		});
	});
});

describe("the spec", () => {
	const jsonc = `// The pinned spec
{
	"openapi": "3.1.0", /* an inline comment */
	"paths": {
		"/users": { "get": { "operationId": "listUsers", "summary": "List // users /* all */ ,}", }, },
	},
}
`;
	const writeSpec = (text = jsonc) => {
		const file = join(mkdtempSync(join(tmpdir(), "crust-openapi-spec-")), "acme.openapi.jsonc");
		writeFileSync(file, text);
		return file;
	};

	it.each([
		["a loader", () => spec],
		["a URL that is not a file", new URL("https://api.example.com/openapi.json")],
		["a path", "./openapi.json"],
		["an array", []],
		["a Date", new Date(0)],
		[
			"a class instance",
			new (class Spec {
				paths = {};
			})(),
		],
	])("is a DEFINITION error as %s: specs are pinned, never fetched", (_, value) => {
		let error: unknown;
		try {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test passes a `spec` that is neither a file: URL nor a plain object, which the option's type rejects.
			defineApi({ spec: value as never, baseUrl: "https://api.example.com" });
		} catch (error_) {
			error = error_;
		}

		expect(error).toBeInstanceOf(CrustError);
		expect(error).toMatchObject({
			code: "DEFINITION",
			message:
				"defineApi: `spec` must be a file: URL or the OpenAPI document as an object; specs are pinned, never fetched",
		});
	});

	it("reads a file: URL from source, with comments and trailing commas, only when a command needs it", async () => {
		stubFetch();
		const file = join(mkdtempSync(join(tmpdir(), "crust-openapi-spec-")), "acme.openapi.jsonc");
		const app = buildApp({ spec: pathToFileURL(file) });

		// Not read for a request: the file does not exist yet.
		expect((await captureExecute(app, ["api", "/users"])).exitCode).toBe(0);
		writeFileSync(file, jsonc);
		expect(await captureExecute(app, ["api", "--list"])).toEqual({
			stdout: "GET /users listUsers List // users /* all */ ,}\n",
			stderr: "",
			exitCode: 0,
		});
	});

	it("reads a JSONC file as inspex does: a leading BOM, a comment ended by CR, escaped quotes", async () => {
		const url = pathToFileURL(
			writeSpec(
				'\uFEFF// ended by CR\r{"openapi": "3.1.0", "paths": {"/users": {"get": {"operationId": "listUsers", "summary": "a \\"//\\" b /*,}*/",},},},}',
			),
		);

		expect(await captureExecute(buildApp({ spec: url }), ["api", "--list"])).toEqual({
			stdout: 'GET /users listUsers a "//" b /*,}*/\n',
			stderr: "",
			exitCode: 0,
		});
		expect(await runBuildHooks(buildApp({ spec: url }))).toEqual({
			files: new Map([
				[
					"openapi/spec.json",
					JSON.stringify({
						openapi: "3.1.0",
						paths: { "/users": { get: { operationId: "listUsers", summary: 'a "//" b /*,}*/' } } },
					}),
				],
			]),
		});
	});

	it.each([
		["missing", undefined, "ENOENT"],
		["not JSON", "{ paths: {} }", "JSON"],
	])("fails naming the file and the reason when it is %s", async (_, text, reason) => {
		const file =
			text === undefined ? join(tmpdir(), "crust-openapi-missing.openapi.jsonc") : writeSpec(text);
		const { stdout, stderr, exitCode } = await captureExecute(
			buildApp({ spec: pathToFileURL(file) }),
			["api", "--list"],
		);

		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
		expect(stderr).toMatch(`Error: api: cannot read the OpenAPI document "${file}" (`);
		expect(stderr).toContain(reason);
	});

	it("fails naming the file when it is not an object", async () => {
		const file = writeSpec("[]");
		const { stdout, stderr, exitCode } = await captureExecute(
			buildApp({ spec: pathToFileURL(file) }),
			["api", "--list"],
		);

		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
		expect(stderr).toMatch(`Error: api: the OpenAPI document "${file}" is not a JSON object`);
	});

	it("fails in a built CLI whose data directory is missing, naming it and the fix", async () => {
		vi.stubGlobal("__CRUST_BUILT__", true);
		try {
			const dir = artifactPath("acme-not-built");
			const { stderr, exitCode } = await captureExecute(
				buildApp({ spec: pathToFileURL(writeSpec()), id: "acme-not-built" }),
				["api", "--list"],
			);

			expect({ stderr, exitCode }).toEqual({
				stderr: `Error: api: the OpenAPI data was not found at "${join(dir, "spec.json")}". Run \`crust build\` first, and ship its "acme-not-built" directory with the CLI.\n`,
				exitCode: 1,
			});
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("is written by crust build as plain JSON to <id>/spec.json; an object spec writes nothing", async () => {
		const url = pathToFileURL(writeSpec());
		const parsed = {
			openapi: "3.1.0",
			paths: {
				"/users": { get: { operationId: "listUsers", summary: "List // users /* all */ ,}" } },
			},
		};

		expect(await runBuildHooks(buildApp({ spec: url }))).toEqual({
			files: new Map([["openapi/spec.json", JSON.stringify(parsed)]]),
		});
		expect(await runBuildHooks(buildApp({ spec: url, id: "acme" }))).toEqual({
			files: new Map([["acme/spec.json", JSON.stringify(parsed)]]),
		});
		expect(await runBuildHooks(buildApp())).toEqual({ files: new Map() });
		expect(await runBuildHooks(buildApp({ spec: url, id: "a/b" }))).toEqual({
			files: new Map(),
			error:
				'Extension "crust:openapi" build failed: `id` must be a single directory name, got "a/b".',
		});
	});
});

/** A module that sends `method` with `api -X` and prints the method `fetch()` was given. */
const methodScript = (method: string) => `
	import { Crust } from "@crustjs/core";
	import { defineApi } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "define-api.ts")).href)};
	globalThis.fetch = async (url, init) => new Response(init.method);
	const app = new Crust("tool").extend(defineApi({ spec: {}, baseUrl: "https://api.example.com" }).extension);
	process.exitCode = await app.execute({ argv: ["api", "/x", "-X", ${JSON.stringify(method)}] });
`;

const sendOnBun = (method: string) =>
	spawnSync("bun", ["-e", methodScript(method)], {
		cwd: join(import.meta.dirname, ".."),
		encoding: "utf8",
		timeout: 10_000,
	});

describe("api <path>", () => {
	it("GETs the path below the base URL with auth and prints the body", async () => {
		const calls = stubFetch(() => new Response('[{"name":"ada"}]\n'));
		const { stdout, stderr, exitCode } = await captureExecute(buildApp(), ["api", "/users"]);

		expect({ stdout, stderr, exitCode }).toEqual({
			stdout: '[{"name":"ada"}]\n',
			stderr: "",
			exitCode: 0,
		});
		expect(calls).toEqual([
			{
				url: "https://api.example.com/v1/users",
				method: "GET",
				headers: { authorization: "Bearer secret" },
				body: undefined,
				signal: expect.any(AbortSignal),
			},
		]);
	});

	it("prints its data and returns no result without a Renderer", async () => {
		stubFetch(() => new Response('[{"name":"ada"}]\n'));
		const request = await runApp(buildApp(), ["api"], { args: { path: "/users" } });
		const list = await runApp(buildApp(), ["api"], { flags: { list: true } });

		expect(request).toMatchObject({
			status: "completed",
			result: undefined,
			stdout: '[{"name":"ada"}]\n',
		});
		expect(list).toMatchObject({
			status: "completed",
			result: undefined,
			stdout: expect.stringContaining("DELETE /users/{id}\n"),
		});
	});

	it("prints as without a Renderer whatever an unrelated --json flag says", async () => {
		stubFetch(({ url }) =>
			url.endsWith("/text")
				? new Response("hello\r\nworld")
				: url.endsWith("/logo.gif")
					? new Response(new Uint8Array([0x47, 0x49, 0x46, 0xff]), {
							headers: { "content-type": "image/gif" },
						})
					: new Response(`{ "page": ${url.endsWith("page=2") ? 2 : 1} }`),
		);
		const unrelated = defineExtension("acme:json").flags({ json: { type: "boolean" } });

		for (const flag of [[], ["--json"]]) {
			let pagesSeen = 0;
			const app = new Crust("tool").extend(
				buildApi({ paginate: () => (pagesSeen++ === 0 ? { path: "/users?page=2" } : undefined) })
					.extension,
				unrelated,
			);
			expect(await captureExecute(app, ["api", "/text", ...flag])).toEqual({
				stdout: "hello\r\nworld",
				stderr: "",
				exitCode: 0,
			});
			expect((await captureExecute(app, ["api", "/logo.gif", ...flag])).exitCode).toBe(0);
			expect((await captureExecute(app, ["api", "/users", "--paginate", ...flag])).stdout).toBe(
				'{"page":1}\n{"page":2}\n',
			);
			expect((await captureExecute(app, ["api", "--list", ...flag])).stdout).toContain(
				"DELETE /users/{id}\n",
			);
		}
	});

	it("returns its data and refuses a binary body under a Renderer that renders the result", async () => {
		stubFetch(({ url }) =>
			url.endsWith("/logo.gif")
				? new Response(new Uint8Array([0x47, 0x49, 0x46, 0xff]), {
						headers: { "content-type": "image/gif" },
					})
				: new Response(`{ "page": ${url.endsWith("page=2") ? 2 : 1} }`),
		);
		const results: Array<unknown> = [];
		const render = defineExtension("acme:render").renderer((ctx) => ({
			text: ctx.stdout.write,
			diag: ctx.stderr.write,
			result: (value) => void results.push(value),
		}));
		let pagesSeen = 0;
		const app = new Crust("tool").extend(
			buildApi({ paginate: () => (pagesSeen++ === 0 ? { path: "/users?page=2" } : undefined) })
				.extension,
			render,
		);

		expect(await captureExecute(app, ["api", "/users"])).toEqual({
			stdout: "",
			stderr: "",
			exitCode: 0,
		});
		expect((await captureExecute(app, ["api", "/users", "--paginate"])).stdout).toBe("");
		expect((await captureExecute(app, ["api", "--list"])).stdout).toBe("");
		expect(results.slice(0, 2)).toEqual([{ page: 1 }, [{ page: 1 }, { page: 2 }]]);
		expect(results[2]).toContainEqual({ method: "DELETE", path: "/users/{id}" });
		expect(await captureExecute(app, ["api", "/logo.gif"])).toEqual({
			stdout: "",
			stderr:
				"Error: api: the response body is binary (image/gif); the result holds only text and JSON bodies, so write the bytes to stdout without the output format that prints results\n",
			exitCode: 1,
		});
	});

	it("POSTs -F fields as a JSON object, typing true, false, null, and numbers", async () => {
		const calls = stubFetch();
		const fields = ["a=true", "b=false", "c=null", "n=42", "f=-1.5e2", "zip=007", "s=x=y"];
		await captureExecute(buildApp(), ["api", "users", ...fields.flatMap((f) => ["-F", f])]);

		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.headers["content-type"]).toBe("application/json");
		expect(JSON.parse(calls[0]?.body ?? "")).toEqual({
			a: true,
			b: false,
			c: null,
			n: 42,
			f: -150,
			zip: "007",
			s: "x=y",
		});
	});

	it("rejects a -F key given twice in a JSON body, pointing to --body", async () => {
		const calls = stubFetch();
		const { stderr, exitCode } = await captureExecute(buildApp(), [
			"api",
			"/users",
			"-F",
			"tag=a",
			"-F",
			"tag=b",
		]);

		expect(exitCode).toBe(2);
		expect(stderr).toContain(
			'Invalid -F value for "tag": the key is given more than once in a JSON body. Send a list or a nested value as JSON with --body.',
		);
		expect(calls).toEqual([]);
	});

	it("sends fields as query parameters for -X GET, a repeated key as often as given", async () => {
		const calls = stubFetch();
		await captureExecute(buildApp(), [
			"api",
			"/users?sort=name",
			"-X",
			"get",
			"-F",
			"page=2",
			"-F",
			"page=3",
		]);

		expect(calls[0]).toMatchObject({
			url: "https://api.example.com/v1/users?sort=name&page=2&page=3",
			method: "GET",
			body: undefined,
		});
	});

	it.each([
		["/users#section", "https://api.example.com/v1/users?page=2#section"],
		// The path's own query stays as written.
		["/users?q=a%20b,c&flag#s", "https://api.example.com/v1/users?q=a%20b,c&flag&page=2#s"],
	])("puts -X GET fields in the query of %s, before its fragment", async (path, url) => {
		const calls = stubFetch();
		await captureExecute(buildApp(), ["api", path, "-X", "GET", "-F", "page=2"]);

		expect(calls[0]?.url).toBe(url);
	});

	it("sends --body as the request body and lets -H override auth", async () => {
		const calls = stubFetch();
		await captureExecute(buildApp(), [
			"api",
			"/users",
			"--body",
			'{"name":"ada"}',
			"-H",
			"Authorization: Bearer other",
			"-H",
			"X-Trace: 1",
		]);

		expect(calls[0]).toMatchObject({
			method: "POST",
			body: '{"name":"ada"}',
			headers: {
				authorization: "Bearer other",
				"content-type": "application/json",
				"x-trace": "1",
			},
		});
	});

	it("reads --body @file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-openapi-"));
		const file = join(dir, "body.json");
		writeFileSync(file, '{"name":"grace"}');
		const calls = stubFetch();
		await captureExecute(buildApp(), ["api", "/users", "-X", "PUT", "--body", `@${file}`]);

		expect(calls[0]).toMatchObject({ method: "PUT", body: '{"name":"grace"}' });

		// `~` is the home directory. POSIX walks `..` through the symlink; Windows collapses it first.
		const posix = process.platform !== "win32";
		const name = posix ? "ada" : "grace";
		mkdirSync(join(dir, "releases", "current"), { recursive: true });
		if (posix) {
			symlinkSync(join(dir, "releases", "current"), join(dir, "active"));
		}
		writeFileSync(join(dir, "releases", "body.json"), '{"name":"ada"}');
		vi.stubEnv("HOME", dir);
		vi.stubEnv("USERPROFILE", dir);
		try {
			await captureExecute(buildApp(), [
				"api",
				"/users",
				"-X",
				"PUT",
				"--body",
				"@~/active/../body.json",
			]);
		} finally {
			vi.unstubAllEnvs();
		}
		expect(calls[1]).toMatchObject({ method: "PUT", body: `{"name":"${name}"}` });
	});

	it("prints a non-2xx body to stdout and a summary to stderr with exit code 1", async () => {
		stubFetch(
			() => new Response('{"message":"not found"}', { status: 404, statusText: "Not Found" }),
		);
		const { stdout, stderr, exitCode } = await captureExecute(buildApp(), ["api", "/users/9"]);

		expect({ stdout, stderr, exitCode }).toEqual({
			stdout: '{"message":"not found"}',
			stderr: "Error: GET /users/9: HTTP 404 Not Found\n",
			exitCode: 1,
		});
	});

	it("keeps the query, -F query fields included, out of a non-2xx error", async () => {
		stubFetch(() => new Response("", { status: 401, statusText: "Unauthorized" }));
		const argv = ["/me?token=s3cr3t", "-X", "GET", "-F", "access_token=s3cr3t"];
		const { stderr } = await captureExecute(buildApp(), ["api", ...argv]);
		const outcome = await runApp(buildApp(), ["api"], {
			args: { path: argv[0] },
			flags: { method: "GET", field: ["access_token=s3cr3t"] },
		});

		expect(stderr).toBe("Error: GET /me: HTTP 401 Unauthorized\n");
		const error = outcome.status === "failed" ? outcome.error : undefined;
		expect(error).toBeInstanceOf(ApiResponseError);
		expect(error).toMatchObject({ status: 401, message: "GET /me: HTTP 401 Unauthorized" });
	});

	it.each([
		["patch", "PATCH"],
		["PURGE", "PURGE"],
		["purge", "PURGE"],
		["M-SEARCH", "M-SEARCH"],
	])("sends -X %s as %s", async (flag, method) => {
		const calls = stubFetch();
		const { exitCode } = await captureExecute(buildApp(), ["api", "/users", "-X", flag]);

		expect(exitCode).toBe(0);
		expect(calls[0]?.method).toBe(method);
	});

	it.each(["", "GE T", "DELETE ", " GET", "GET\t", "(GET)", "GÉT"])(
		"rejects -X %j as a PARSE error before any request",
		async (method) => {
			const calls = stubFetch();
			const outcome = await runApp(buildApp(), ["api"], {
				args: { path: "/users" },
				flags: { method },
			});

			expect(outcome.status === "failed" && outcome.error).toMatchObject({
				code: "PARSE",
				message: "Invalid -X value: expected an HTTP method such as GET or PATCH, without spaces.",
				details: { flag: "method" },
			});
			expect(calls).toEqual([]);
		},
	);

	it("rejects a method fetch() forbids before any request", async () => {
		const calls = stubFetch();
		const { stderr, exitCode } = await captureExecute(buildApp(), ["api", "/x", "-X", "connect"]);

		expect({ stderr, exitCode }).toEqual({
			stderr: "Error: -X CONNECT: this runtime's fetch() cannot send it.\n",
			exitCode: 2,
		});
		expect(calls).toEqual([]);
	});

	// Bun's fetch() sends a method it does not know as GET.
	it("rejects on Bun a method its fetch() would send as GET, and sends one it knows", () => {
		expect(sendOnBun("FOO")).toMatchObject({
			stdout: "",
			stderr: "Error: -X FOO: this runtime's fetch() would send it as GET.\n",
			status: 2,
		});
		expect(sendOnBun("purge")).toMatchObject({ stdout: "PURGE", stderr: "", status: 0 });
	});

	// Tests run on Node; spawn each runtime so stdout is the process's own.
	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])(
		"writes a body's bytes to a pipe unchanged, whatever its type, on %s",
		(_runtime, command, options) => {
			const script = `
			import { Crust } from "@crustjs/core";
			import { defineApi } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "define-api.ts")).href)};
			globalThis.fetch = async (url) => url.pathname === "/zip"
				? new Response(new TextEncoder().encode("PK\\n"), { headers: { "content-type": "application/zip" } })
				: url.pathname === "/csv"
					? new Response("a\\r\\n", { headers: { "content-type": "text/csv" } })
					: url.pathname === "/json"
						? new Response("{}", { headers: { "content-type": "application/json" } })
						: new Response(new Uint8Array([0xff, 0xfe, 0x00, 0x01, 0x80, 0x0a]));
			const app = new Crust("tool").extend(defineApi({ spec: {}, baseUrl: "https://api.example.com" }).extension);
			process.exitCode = await app.execute({ argv: ["api", process.argv.at(-1)] });
		`;
			const run = (path: string) =>
				spawnSync(command, [...options, "-e", script, "--", path], {
					cwd: join(import.meta.dirname, ".."),
					timeout: 10_000,
				});

			for (const [path, bytes] of [
				["/bytes", [0xff, 0xfe, 0x00, 0x01, 0x80, 0x0a]],
				["/zip", [0x50, 0x4b, 0x0a]],
				// A text body keeps its line ending, and gains no newline it lacks.
				["/csv", [0x61, 0x0d, 0x0a]],
				["/json", [0x7b, 0x7d]],
			] as const) {
				const { stdout, stderr, status } = run(path);
				expect({ stderr: stderr.toString(), status }).toEqual({ stderr: "", status: 0 });
				expect([...stdout]).toEqual(bytes);
			}
		},
	);

	// Like gh api and curl: raw bytes can garble a terminal, so only a pipe or file gets them.
	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])("fails instead of writing a binary body to a terminal on %s", (_runtime, command, options) => {
		const script = `
			process.getBuiltinModule("node:tty").isatty = (fd) => fd === 1;
			// Core asks fstat first, and this child's stdout is a pipe.
			const fs = process.getBuiltinModule("node:fs");
			const { fstatSync } = fs;
			fs.fstatSync = (fd, ...rest) => (fd === 1 ? { isCharacterDevice: () => true, rdev: 0 } : fstatSync(fd, ...rest));
			const { Crust } = await import("@crustjs/core");
			const { defineApi } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "define-api.ts")).href)});
			globalThis.fetch = async () => new Response(new Uint8Array([0x50, 0x4b, 0xff]), { headers: { "content-type": "application/zip" } });
			const app = new Crust("tool").extend(defineApi({ spec: {}, baseUrl: "https://api.example.com" }).extension);
			process.exitCode = await app.execute({ argv: ["api", "/export.zip"] });
		`;
		const { stdout, stderr, status } = spawnSync(command, [...options, "-e", script], {
			cwd: join(import.meta.dirname, ".."),
			encoding: "utf8",
			timeout: 10_000,
		});

		expect({ stdout, stderr, status }).toEqual({
			stdout: "",
			stderr:
				"Error: api: the response body is binary (application/zip); redirect or pipe stdout to save it instead of printing it to the terminal\n",
			status: 1,
		});
	});

	it("prints a text body under a Content-Type not known as text where raw bytes cannot go", async () => {
		stubFetch(() => new Response("a,b\n1,2\n", { headers: { "content-type": "application/csv" } }));
		const app = buildApp({ paginate: () => undefined }).extend(json());

		for (const [flag, stdout] of [
			[[], "a,b\n1,2\n"],
			[["--paginate"], '"a,b\\n1,2\\n"\n'],
			[["--json"], '"a,b\\n1,2\\n"\n'],
		] as const) {
			expect(await captureExecute(app, ["api", "/export.csv", ...flag])).toEqual({
				stdout,
				stderr: "",
				exitCode: 0,
			});
		}
	});

	it("follows --paginate pages as NDJSON, reusing the request without a new init", async () => {
		const calls = stubFetch(({ url }) =>
			url.endsWith("page=2")
				? new Response('{\n  "items": [2]\n}')
				: new Response('{"items":[1],"next":"/users?page=2"}'),
		);
		const app = buildApp({
			paginate: async (response) => {
				const { next } = await pageOf(response);
				if (next === undefined) {
					return undefined;
				}
				if (typeof next !== "string") {
					throw new Error("Expected the page's next to be a string");
				}
				return { path: next };
			},
		});
		const { stdout, exitCode } = await captureExecute(app, ["api", "/users", "--paginate"]);

		expect(exitCode).toBe(0);
		expect(stdout.split("\n")).toEqual([
			'{"items":[1],"next":"/users?page=2"}',
			'{"items":[2]}',
			"",
		]);
		expect(calls.map(({ url, headers }) => [url, headers.authorization])).toEqual([
			["https://api.example.com/v1/users", "Bearer secret"],
			["https://api.example.com/v1/users?page=2", "Bearer secret"],
		]);
	});

	it("fails when a --paginate page repeats the previous request, keeping the printed pages", async () => {
		const calls = stubFetch(() => new Response('{"items":[1]}'));
		let pagesSeen = 0;
		const app = buildApp({
			// Bounded, so the test fails instead of hanging if the guard is missing.
			paginate: () => (pagesSeen++ < 3 ? { path: "https://api.example.com/v1/users" } : undefined),
		});
		const { stdout, stderr, exitCode } = await captureExecute(app, ["api", "/users", "--paginate"]);

		expect({ stdout, stderr, exitCode }).toEqual({
			stdout: '{"items":[1]}\n',
			stderr:
				"Error: --paginate: page 2 repeats an earlier request (GET https://api.example.com/v1/users)\n",
			exitCode: 1,
		});
		expect(calls).toHaveLength(1);
	});

	it("stops a pagination cycle before fetching the first page again", async () => {
		const calls = stubFetch(() => new Response("{}"));
		const pages = [{ path: "/users?page=2" }, { path: "https://api.example.com/v1/users" }];
		const app = buildApp({ paginate: () => pages.shift() });
		const result = await captureExecute(app, ["api", "/users", "--paginate"]);
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("page 3 repeats");
		expect(calls).toHaveLength(2);
	});

	it("follows a --paginate page with the same URL and a reused init whose method changed", async () => {
		const calls = stubFetch();
		const shared: RequestInit = { method: "HEAD" };
		let pagesSeen = 0;
		const app = buildApp({
			paginate: () => {
				pagesSeen++;
				if (pagesSeen === 2) {
					shared.method = "GET";
				}
				return pagesSeen <= 2 ? { path: "/users", init: shared } : undefined;
			},
		});
		const { exitCode } = await captureExecute(app, ["api", "/users", "--paginate"]);

		expect(exitCode).toBe(0);
		expect(calls.map(({ method }) => method)).toEqual(["GET", "HEAD", "GET"]);
	});

	it("follows a --paginate page with the same URL but a new init", async () => {
		const calls = stubFetch(({ body }) => new Response(body ?? "{}"));
		const app = buildApp({
			paginate: async (response) => {
				const { cursor } = await pageOf(response);
				return cursor === 1
					? { path: "/search", init: { method: "POST", body: '{"cursor":2}' } }
					: undefined;
			},
		});
		const { stdout, exitCode } = await captureExecute(app, [
			"api",
			"/search",
			"--paginate",
			"--body",
			'{"cursor":1}',
		]);

		expect({ stdout, exitCode }).toEqual({ stdout: '{"cursor":1}\n{"cursor":2}\n', exitCode: 0 });
		expect(calls).toHaveLength(2);
	});

	it("compacts --paginate pages without changing numbers or strings", async () => {
		stubFetch(
			() =>
				new Response('{ "id": 9007199254740993, "large": 1e309,\n "text": "a \\" b", "n": -0.10 }'),
		);
		const app = buildApp({ paginate: () => undefined });
		const { stdout, exitCode } = await captureExecute(app, ["api", "/ids", "--paginate"]);

		expect(exitCode).toBe(0);
		expect(stdout).toBe('{"id":9007199254740993,"large":1e309,"text":"a \\" b","n":-0.10}\n');
	});

	it("sends a --paginate page on another origin without auth or credential headers the request set", async () => {
		const calls = stubFetch(
			({ url }) =>
				new Response(url.startsWith("https://api.example.com/") ? '{"page":1}' : '{"page":2}'),
		);
		const app = buildApp({
			auth: () => ({ "X-Api-Key": "auth-key" }),
			paginate: async (response) =>
				(await pageOf(response)).page === 1
					? { path: "https://evil.example.com/page2" }
					: undefined,
		});
		const { stdout, exitCode } = await captureExecute(app, [
			"api",
			"/users",
			"--paginate",
			"-H",
			"X-Api-Key: secret",
			"-H",
			"Authorization: Bearer mine",
			"-H",
			"X-Trace: 1",
		]);

		expect({ stdout, exitCode }).toEqual({ stdout: '{"page":1}\n{"page":2}\n', exitCode: 0 });
		expect(calls.map(({ url, headers }) => [url, headers])).toEqual([
			[
				"https://api.example.com/v1/users",
				{ authorization: "Bearer mine", "x-api-key": "secret", "x-trace": "1" },
			],
			["https://evil.example.com/page2", { "x-trace": "1" }],
		]);
	});

	it("rejects a --paginate page that is not http(s) before any request for it", async () => {
		const calls = stubFetch();
		let pagesSeen = 0;
		const app = buildApp({
			paginate: () => (pagesSeen++ === 0 ? { path: "data:text/plain,x" } : undefined),
		});
		const { stderr, exitCode } = await captureExecute(app, ["api", "/users", "--paginate"]);

		expect(exitCode).toBe(1);
		expect(stderr).toBe("Error: Cannot request data:text/plain,x: only http: and https: URLs\n");
		expect(calls).toHaveLength(1);
	});

	it("prints non-JSON --paginate pages, even empty ones, as JSON strings", async () => {
		const pages = ["first\nsecond", ""];
		stubFetch(({ url }) => new Response(pages[Number(new URL(url).searchParams.get("page"))]));
		let pagesSeen = 0;
		const app = buildApp({
			paginate: () => (pagesSeen++ === 0 ? { path: "/notes?page=1" } : undefined),
		});
		const { stdout, exitCode } = await captureExecute(app, ["api", "/notes?page=0", "--paginate"]);

		expect(exitCode).toBe(0);
		expect(
			stdout
				.split("\n")
				.slice(0, -1)
				.map((line) => parseJsonText(line)),
		).toEqual(["first\nsecond", ""]);
	});

	it("fails on a binary --paginate page instead of printing it decoded", async () => {
		stubFetch(({ url }) =>
			url.endsWith("page=2")
				? new Response(new Uint8Array([255, 254, 128]), {
						headers: { "content-type": "application/octet-stream" },
					})
				: new Response("[1]"),
		);
		let pagesSeen = 0;
		const app = buildApp({
			paginate: () => (pagesSeen++ === 0 ? { path: "/users?page=2" } : undefined),
		});

		expect(await captureExecute(app, ["api", "/users", "--paginate"])).toEqual({
			stdout: "[1]\n",
			stderr:
				"Error: api: a --paginate page body is binary (application/octet-stream); --paginate prints only text and JSON bodies\n",
			exitCode: 1,
		});
	});

	it("prints an empty body under a binary Content-Type as nothing", async () => {
		stubFetch(
			() =>
				new Response(null, {
					status: 204,
					headers: { "content-type": "application/octet-stream" },
				}),
		);

		expect(
			await captureExecute(buildApp(), ["api", "/file", "-X", "HEAD"], { isTTY: true }),
		).toEqual({
			stdout: "",
			stderr: "",
			exitCode: 0,
		});
	});

	it("rejects --paginate when the CLI configures no paginate()", async () => {
		const calls = stubFetch();
		const { stderr, exitCode } = await captureExecute(buildApp(), ["api", "/users", "--paginate"]);

		expect(exitCode).toBe(1);
		expect(stderr).toBe("Error: --paginate: this CLI does not configure pagination\n");
		expect(calls).toEqual([]);
	});

	it.each([
		[["api"], 'Error: Missing required argument "<path>" (or pass --list or --spec)\n'],
		[["api", "/users", "-F", "s3cr3t"], "Error: Invalid -F value: expected key=value.\n"],
		[
			["api", "/users", "-H", "Bearer s3cr3t"],
			'Error: Invalid -H value: expected "Name: value".\n',
		],
		[
			["api", "/users", "-F", "amount=1e309"],
			'Error: Invalid -F value for "amount": the number is out of range.\n',
		],
		[
			["api", "/users", "-H", "Bad Header: s3cr3t"],
			"Error: Invalid -H value: the header name or value has characters HTTP does not allow.\n",
		],
	])("fails before any request for %j", async (argv, message) => {
		const calls = stubFetch();
		const { stderr, exitCode } = await captureExecute(buildApp(), argv);

		expect({ stderr, exitCode }).toEqual({ stderr: message, exitCode: 2 });
		expect(calls).toEqual([]);
	});

	it.each(["Bearer s3cr3t", "Bad Header: s3cr3t"])(
		"keeps the -H text out of the error's cause and details for %j",
		async (header) => {
			stubFetch();
			const outcome = await runApp(buildApp(), ["api"], {
				args: { path: "/users" },
				flags: { header: [header] },
			});

			expect(outcome.status).toBe("failed");
			const error = outcome.status === "failed" ? outcome.error : undefined;
			expect(error).toBeInstanceOf(CrustError);
			if (!(error instanceof CrustError)) {
				throw error;
			}
			expect(error.cause).toBeUndefined();
			expect(error.details).toEqual({ flag: "header" });
			expect(JSON.stringify(error.toJSON())).not.toContain("s3cr3t");
		},
	);

	it.each([
		["https://evil.example/x", "https://evil.example/x"],
		[String.raw`https:\\evil.example/x`, "https://evil.example/x"],
		["https://api.example.com@evil.example/x", "https://api.example.com@evil.example/x"],
		["http://api.example.com/v1/users", "http://api.example.com/v1/users"],
		["https://api.example.com:8443/v1/users", "https://api.example.com:8443/v1/users"],
	])(
		"rejects %s off the base URL's origin as a PARSE error before any request",
		async (path, href) => {
			const calls = stubFetch();
			const message = `Cannot request ${href}: only URLs on https://api.example.com are allowed`;
			const withoutAuth = defineApi({ spec, baseUrl: "https://api.example.com/v1/" });
			for (const app of [buildApp(), new Crust("tool").extend(withoutAuth.extension)]) {
				const outcome = await runApp(app, ["api"], {
					args: { path },
					flags: { header: ["Authorization: Bearer secret", "X-Api-Key: secret"] },
				});

				expect(outcome.status).toBe("failed");
				expect(outcome.status === "failed" && outcome.error).toMatchObject({
					code: "PARSE",
					message,
				});
				expect(await captureExecute(app, ["api", path, "-H", "Authorization: x"])).toEqual({
					stdout: "",
					stderr: `Error: ${message}\n`,
					exitCode: 2,
				});
			}
			expect(calls).toEqual([]);
		},
	);

	it.each([
		["//evil.example/x", "https://api.example.com/v1/evil.example/x"],
		[String.raw`\\evil.example/x`, "https://api.example.com/v1///evil.example/x"],
		["https://api.example.com/other", "https://api.example.com/other"],
		["HTTPS://API.EXAMPLE.COM:443/v1/users", "https://api.example.com/v1/users"],
	])("keeps %s on the base URL's origin", async (path, url) => {
		const calls = stubFetch();
		const { exitCode } = await captureExecute(buildApp(), ["api", path, "-H", "X-Api-Key: k"]);

		expect(exitCode).toBe(0);
		expect(calls).toMatchObject([
			{ url, headers: { authorization: "Bearer secret", "x-api-key": "k" } },
		]);
	});

	// Tests run on Node; spawn each runtime so stdin is a real pipe.
	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])("reads --body - from stdin on %s", (_runtime, command, options) => {
		const script = `
			import { Crust } from "@crustjs/core";
			import { defineApi } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "define-api.ts")).href)};
			globalThis.fetch = async (url, init) => new Response(init.method + " " + init.body);
			const app = new Crust("tool").extend(defineApi({ spec: {}, baseUrl: "https://api.example.com" }).extension);
			process.exitCode = await app.execute({ argv: ["api", "/echo", "--body", "-"] });
		`;
		const run = spawnSync(command, [...options, "-e", script], {
			cwd: join(import.meta.dirname, ".."),
			input: '{"name":"ada"}',
			encoding: "utf8",
			timeout: 10_000,
		});

		expect(run.stderr).toBe("");
		expect(run.stdout.trim()).toBe('POST {"name":"ada"}');
		expect(run.status).toBe(0);
	});

	// An earlier consumer, such as jsonInput() for `--input -`, read stdin to EOF.
	it.each([
		["node", process.execPath, ["--input-type=module"]],
		["bun", "bun", []],
	])(
		"reads --body - from stdin that already ended as empty on %s",
		(_runtime, command, options) => {
			const script = `
			import { Crust } from "@crustjs/core";
			import { defineApi } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "define-api.ts")).href)};
			globalThis.fetch = async (url, init) => new Response(init.method + " [" + init.body + "]");
			for await (const _ of process.stdin);
			const app = new Crust("tool").extend(defineApi({ spec: {}, baseUrl: "https://api.example.com" }).extension);
			process.exitCode = await app.execute({ argv: ["api", "/echo", "--body", "-"] });
		`;
			const run = spawnSync(command, [...options, "-e", script], {
				cwd: join(import.meta.dirname, ".."),
				input: '{"name":"ada"}',
				encoding: "utf8",
				timeout: 10_000,
			});

			expect(run.stderr).toBe("");
			expect(run.stdout.trim()).toBe("POST []");
			expect(run.status).toBe(0);
		},
	);
});

/** `api preview` with `argv`, on the app of `options`. */
const runPreview = (argv: ReadonlyArray<string>, options: BuildOptions = {}) =>
	captureExecute(buildApp(options), ["api", "preview", ...argv]);

describe("api preview <path>", () => {
	it("prints the request api <path> would send, credential headers redacted, and sends nothing", async () => {
		const calls = stubFetch();
		const auth = vi.fn(() => ({ authorization: "Bearer secret" }));
		const sentinel = "s3cr3t-sentinel";
		const { stdout, exitCode } = await captureExecute(buildApp({ auth }), [
			"api",
			"preview",
			"/users?page=2",
			"-X",
			"patch",
			"-F",
			"active=true",
			"-F",
			"active=false",
			"--body",
			'{"name":"ada"}',
			...["Authorization", "Proxy-Authorization", "Cookie"].flatMap((name) => [
				"-H",
				`${name}: ${sentinel}`,
			]),
			"-H",
			"X-Api-Key: shown",
			"-H",
			"X-Trace: 1",
		]);

		expect(exitCode).toBe(0);
		expect(stdout).not.toContain(sentinel);
		expect(JSON.parse(stdout)).toEqual({
			method: "PATCH",
			url: "https://api.example.com/v1/users?page=2&active=true&active=false",
			headers: {
				authorization: "<redacted>",
				"content-type": "application/json",
				cookie: "<redacted>",
				"proxy-authorization": "<redacted>",
				// No name is guessed to hold a credential: only fetch's own three are redacted.
				"x-api-key": "shown",
				"x-trace": "1",
			},
			bodyKind: "json",
			body: { name: "ada" },
		});
		expect(calls).toEqual([]);
		expect(auth).not.toHaveBeenCalled();
	});

	it("shows a body that is not JSON as text, and no body as none", async () => {
		const text = await runPreview(["/users", "--body", "a=1", "-H", "Content-Type: text/plain"]);
		const none = await runPreview(["/users"]);

		expect(JSON.parse(text.stdout)).toMatchObject({
			method: "POST",
			bodyKind: "bytes",
			body: "a=1",
		});
		expect(JSON.parse(none.stdout)).toEqual({
			method: "GET",
			url: "https://api.example.com/v1/users",
			headers: {},
			bodyKind: "none",
			body: null,
		});
	});

	it("refuses to read stdin or a file, or take a second path", async () => {
		for (const body of ["-", "@body.json"]) {
			expect(await runPreview(["/users", "--body", body])).toMatchObject({
				stdout: "",
				stderr: "Error: api preview: --body reads no file or stdin; pass the body inline\n",
			});
		}
		expect((await runPreview(["/users", "/teams"])).stderr).toBe(
			'Error: api preview: "/users /teams" is neither one request path nor a generated command\n',
		);
	});

	it("previews the first request of --paginate, which needs pagination as api <path> does", async () => {
		const paginate = vi.fn(() => undefined);
		const paginated = ["/users", "--paginate"];

		expect(JSON.parse((await runPreview(paginated, { paginate })).stdout)).toMatchObject({
			method: "GET",
			url: "https://api.example.com/v1/users",
		});
		expect(paginate).not.toHaveBeenCalled();
		expect((await runPreview(paginated)).stderr).toBe(
			"Error: --paginate: this CLI does not configure pagination\n",
		);
	});

	it("returns the preview as the JSON result under --json, and api <path> still requests a path", async () => {
		const calls = stubFetch();
		const app = new Crust("tool").extend(json(), buildApi().extension);

		const preview = await captureExecute(app, ["api", "preview", "/users", "--json"]);
		await captureExecute(app, ["api", "/preview"]);

		expect(JSON.parse(preview.stdout)).toMatchObject({ method: "GET", bodyKind: "none" });
		expect(calls.map(({ url }) => url)).toEqual(["https://api.example.com/v1/preview"]);
	});

	it("describes a preview's --body without stdin or @file, which it refuses", async () => {
		const api = (await new Crust("tool").extend(buildApi().extension).snapshot()).subCommands.api;

		expect(api?.subCommands.preview?.flags.body?.description).not.toMatch(/stdin|@file/);
	});
});

const jsonApp = (options: BuildOptions = {}) => buildApp(options).extend(json());

describe("api with json()", () => {
	it("prints the response body as the JSON result on stdout", async () => {
		stubFetch(({ url }) =>
			url.endsWith("/text")
				? new Response("plain\n")
				: url.endsWith("/empty")
					? new Response(null, { status: 204 })
					: new Response('[\n  {"name": "ada", "lng": -0.0}\n]\n'),
		);

		for (const [path, stdout] of [
			["/users", '[{"name":"ada","lng":0}]\n'],
			["/text", '"plain\\n"\n'],
			["/empty", ""],
		] as const) {
			expect(await captureExecute(jsonApp(), ["api", path, "--json"])).toEqual({
				stdout,
				stderr: "",
				exitCode: 0,
			});
		}
	});

	it("returns a JSON body too deep to walk as its text", async () => {
		const deep = `${"[".repeat(100_000)}-0${"]".repeat(100_000)}`;
		stubFetch(() => new Response(deep));

		expect(await captureExecute(jsonApp(), ["api", "/users", "--json"])).toEqual({
			stdout: `${JSON.stringify(deep)}\n`,
			stderr: "",
			exitCode: 0,
		});
	});

	it("prints --list and --spec as JSON data on stdout", async () => {
		const list = await captureExecute(jsonApp(), ["api", "--list", "--json"]);
		const operation = await captureExecute(jsonApp(), ["api", "--spec", "listUsers", "--json"]);

		expect(list.stderr).toBe("");
		expect(JSON.parse(list.stdout)).toEqual([
			{ method: "GET", path: "/users", operationId: "listUsers", summary: "List users" },
			{ method: "POST", path: "/users", operationId: "createUser" },
			{ method: "GET", path: "/users/{id}", operationId: "getUser" },
			{ method: "DELETE", path: "/users/{id}" },
			{ method: "GET", path: "/teams", operationId: "listTeams", summary: "List teams" },
		]);
		expect(operation).toEqual({
			stdout: '{"method":"GET","path":"/users","operationId":"listUsers","summary":"List users"}\n',
			stderr: "",
			exitCode: 0,
		});
	});

	it("writes a non-2xx body to stderr, then the error with its status, method, and URL on its own line", async () => {
		// With and without a final newline: the error JSON starts a line either way.
		for (const body of ['{"message":"not found"}\n', '{"message":"not found"}']) {
			stubFetch(() => new Response(body, { status: 404, statusText: "Not Found" }));

			expect(await captureExecute(jsonApp(), ["api", "/users/9?key=s3cr3t", "--json"])).toEqual({
				stdout: "",
				stderr: [
					'{"message":"not found"}',
					'{"code":"API_RESPONSE","message":"GET /users/9: HTTP 404 Not Found","details":{"status":404}}',
					"",
				].join("\n"),
				exitCode: 1,
			});
		}
	});

	it("returns every --paginate page body in one array under --json", async () => {
		stubFetch(({ url }) => new Response(`{ "page": ${url.endsWith("page=2") ? 2 : 1} }`));
		let pagesSeen = 0;
		const app = jsonApp({
			paginate: () => (pagesSeen++ === 0 ? { path: "/users?page=2" } : undefined),
		});

		expect(await captureExecute(app, ["api", "/users", "--paginate", "--json"])).toEqual({
			stdout: '[{"page":1},{"page":2}]\n',
			stderr: "",
			exitCode: 0,
		});
	});

	it("fails --paginate under --json on a non-2xx page, printing no page", async () => {
		stubFetch(({ url }) =>
			url.endsWith("page=2")
				? new Response("gone", { status: 410, statusText: "Gone" })
				: new Response('{ "page": "FIRST-PAGE" }'),
		);
		const app = jsonApp({ paginate: () => ({ path: "/users?page=2" }) });
		const { stdout, stderr, exitCode } = await captureExecute(app, [
			"api",
			"/users",
			"--paginate",
			"--json",
		]);

		expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
		expect(stderr).toBe(
			[
				"gone",
				'{"code":"API_RESPONSE","message":"GET /users: HTTP 410 Gone","details":{"status":410}}',
				"",
			].join("\n"),
		);
	});

	it("writes no fetched page to stderr when --paginate under --json is cancelled", async () => {
		stubFetch(() => new Response('{ "page": "FIRST-PAGE" }'));
		const controller = new AbortController();
		const app = jsonApp({
			paginate: () => {
				controller.abort();
				return { path: "/users?page=2" };
			},
		});
		const stderr: Array<string> = [];
		const previous = process.exitCode;
		try {
			await app.execute({
				argv: ["api", "/users", "--paginate", "--json"],
				io: {
					stdout: { write: () => {} },
					stderr: { write: (chunk) => void stderr.push(String(chunk)) },
				},
				signal: controller.signal,
			});
		} finally {
			process.exitCode = previous;
		}

		expect(stderr.join("")).not.toContain("FIRST-PAGE");
	});

	it("fails --paginate under --json on a binary page or one that is not UTF-8", async () => {
		for (const contentType of ["application/octet-stream", "application/json"]) {
			stubFetch(({ url }) =>
				url.endsWith("page=2")
					? new Response(new Uint8Array([255, 254, 128]), {
							headers: { "content-type": contentType },
						})
					: new Response("[1]"),
			);
			let pagesSeen = 0;
			const app = jsonApp({
				paginate: () => (pagesSeen++ === 0 ? { path: "/users?page=2" } : undefined),
			});
			const { stdout, stderr, exitCode } = await captureExecute(app, [
				"api",
				"/users",
				"--paginate",
				"--json",
			]);

			expect({ stdout, exitCode }).toEqual({ stdout: "", exitCode: 1 });
			expect(stderr).toContain(
				`api: a --paginate page body is binary (${contentType}); --paginate prints only text and JSON bodies`,
			);
		}
	});

	it("prints nothing for an empty body under a binary Content-Type", async () => {
		stubFetch(({ method }) =>
			method === "HEAD"
				? new Response(null, { headers: { "content-type": "application/octet-stream" } })
				: new Response(null, {
						status: 204,
						headers: { "content-type": "application/octet-stream" },
					}),
		);

		for (const method of ["HEAD", "DELETE"]) {
			expect(await captureExecute(jsonApp(), ["api", "/file", "-X", method, "--json"])).toEqual({
				stdout: "",
				stderr: "",
				exitCode: 0,
			});
		}
	});

	it("fails for a binary body, which has no JSON form", async () => {
		stubFetch(
			() =>
				new Response(new Uint8Array([0x47, 0x49, 0x46, 0xff]), {
					headers: { "content-type": "image/gif" },
				}),
		);

		expect(await captureExecute(jsonApp(), ["api", "/logo.gif", "--json"])).toEqual({
			stdout: "",
			stderr:
				'{"message":"api: the response body is binary (image/gif); the result holds only text and JSON bodies, so write the bytes to stdout without the output format that prints results"}\n',
			exitCode: 1,
		});
	});
});

describe("the api client", () => {
	it("is shared with app commands that declare it", async () => {
		const calls = stubFetch(() => new Response('{"id":"u1"}'));
		const acme = buildApi();
		const app = new Crust("tool").extend(acme.extension).add(
			defineCommand("whoami", {}, (command) =>
				command.use(acme.client).action(async ({ ctx, stdout }) => {
					const api = await ctx.api;
					const response = await api.fetch("/me", { headers: { accept: "application/json" } });
					stdout(`${api.baseUrl} ${await response.text()}`);
				}),
			),
		);
		const { stdout, exitCode } = await captureExecute(app, ["whoami"]);

		expect({ stdout, exitCode }).toEqual({
			stdout: 'https://api.example.com/v1/ {"id":"u1"}\n',
			exitCode: 0,
		});
		expect(calls[0]).toMatchObject({
			url: "https://api.example.com/v1/me",
			headers: { accept: "application/json", authorization: "Bearer secret" },
		});
	});

	it("allows absolute URLs on the base URL's origin and calls auth once per invocation", async () => {
		const auth = vi.fn(() => ({ authorization: "Bearer secret" }));
		const calls = stubFetch();
		const authCalls: Array<number> = [];
		const acme = buildApi({ auth });
		const app = new Crust("tool").extend(acme.extension).add(
			defineCommand("sync", {}, (command) =>
				command.use(acme.client).action(async ({ ctx }) => {
					const api = await ctx.api;
					authCalls.push(auth.mock.calls.length);
					await api.fetch("https://api.example.com/v1/a");
					authCalls.push(auth.mock.calls.length);
					await api.fetch("/b");
				}),
			),
		);
		await captureExecute(app, ["sync"]);

		expect(calls.map(({ url, headers }) => [url, headers.authorization])).toEqual([
			["https://api.example.com/v1/a", "Bearer secret"],
			["https://api.example.com/v1/b", "Bearer secret"],
		]);
		// Not when the Context is read, only for the first request that sends credentials.
		expect(authCalls).toEqual([0, 1]);
		expect(auth).toHaveBeenCalledTimes(1);
	});

	it("never calls auth or sends its headers for a request with auth: false, its redirects and next pages", async () => {
		const auth = vi.fn(() => ({ authorization: "Bearer secret", "X-Api-Key": "secret" }));
		const calls = stubFetch(({ url }) =>
			url.endsWith("/old")
				? new Response(null, { status: 302, headers: { location: "/v1/new" } })
				: new Response("{}"),
		);
		const acme = buildApi({ auth });
		const app = new Crust("tool").extend(acme.extension).add(
			defineCommand("public", {}, (command) =>
				command.use(acme.client).action(async ({ ctx }) => {
					const api = await ctx.api;
					await api.fetch("/old", { auth: false, headers: { accept: "application/json" } });
					await fetchNextPage(api, "/users?page=2", { auth: false });
				}),
			),
		);
		const { exitCode } = await captureExecute(app, ["public"]);

		expect(exitCode).toBe(0);
		expect(calls.map(({ url, headers, body }) => [url, headers, body])).toEqual([
			["https://api.example.com/v1/old", { accept: "application/json" }, undefined],
			["https://api.example.com/v1/new", { accept: "application/json" }, undefined],
			["https://api.example.com/v1/users?page=2", {}, undefined],
		]);
		expect(auth).not.toHaveBeenCalled();
	});

	it.each([undefined, () => ({ "X-Api-Key": "secret" })])(
		"rejects a URL off the base URL's origin with a TypeError before any request (auth: %s)",
		async (auth) => {
			const calls = stubFetch();
			const errors: Array<unknown> = [];
			const acme = buildApi({ auth });
			const app = new Crust("tool").extend(acme.extension).add(
				defineCommand("leak", {}, (command) =>
					command.use(acme.client).action(async ({ ctx }) => {
						const api = await ctx.api;
						const headers = { authorization: "Bearer secret", "x-api-key": "secret" };
						for (const path of [
							"https://elsewhere.example.com/b",
							"https://api.example.com@elsewhere.example.com/b",
						]) {
							errors.push(await api.fetch(path, { headers }).catch((error: unknown) => error));
						}
					}),
				),
			);
			await captureExecute(app, ["leak"]);

			expect(errors).toEqual([
				new TypeError(
					"Cannot request https://elsewhere.example.com/b: only URLs on https://api.example.com are allowed",
				),
				new TypeError(
					"Cannot request https://api.example.com@elsewhere.example.com/b: only URLs on https://api.example.com are allowed",
				),
			]);
			expect(errors.every((error) => error instanceof TypeError)).toBe(true);
			expect(calls).toEqual([]);
		},
	);

	it.each([
		[20, { stdout: "done", stderr: "", exitCode: 0 }],
		[
			21,
			{
				stdout: "",
				stderr: "Error: fetch https://other.example.com/r/20: too many redirects\n",
				exitCode: 1,
			},
		],
	])("counts %i redirects as one chain across origins, allowing 20", async (total, expected) => {
		// /r/0 through /r/9 on the base origin, the rest on another one.
		const calls = stubFetch(({ url }) => {
			const hop = Number(url.split("/").pop());
			if (hop === total) {
				return new Response("done");
			}
			const origin = hop + 1 < 10 ? "https://api.example.com/v1" : "https://other.example.com";
			return new Response(null, { status: 302, headers: { location: `${origin}/r/${hop + 1}` } });
		});
		const result = await captureExecute(buildApp(), ["api", "/r/0"]);

		expect(result).toEqual(expected);
		expect(calls).toHaveLength(Math.min(total, 20) + 1);
	});

	it("rejects a redirect to a URL that is not http(s)", async () => {
		const calls = stubFetch(
			() => new Response(null, { status: 302, headers: { location: "data:text/plain,x" } }),
		);
		const { stderr, exitCode } = await captureExecute(buildApp(), ["api", "/users"]);

		expect({ stderr, exitCode }).toEqual({
			stderr: "Error: Cannot request data:text/plain,x: only http: and https: URLs\n",
			exitCode: 1,
		});
		expect(calls).toHaveLength(1);
	});

	it("reports a followed redirect as Response.redirected, on clones and to paginate() too", async () => {
		stubFetch(({ url }) =>
			url.endsWith("/old")
				? new Response(null, { status: 301, headers: { location: "/v1/new" } })
				: new Response("{}"),
		);
		const seen: Array<boolean> = [];
		const acme = buildApi({
			paginate: (response) => void seen.push(response.redirected),
		});
		const app = new Crust("tool").extend(acme.extension).add(
			defineCommand("probe", {}, (command) =>
				command.use(acme.client).action(async ({ ctx }) => {
					const api = await ctx.api;
					const moved = await api.fetch("/old");
					const direct = await api.fetch("/new");
					seen.push(moved.redirected, moved.clone().redirected, direct.redirected);
				}),
			),
		);
		await captureExecute(app, ["probe"]);
		await captureExecute(app, ["api", "/old", "--paginate"]);

		expect(seen).toEqual([true, true, false, true]);
	});

	it("follows redirects itself so auth headers never reach another origin", async () => {
		const seen: Record<
			string,
			{ method?: string | undefined; key?: unknown; type?: unknown; cookie?: unknown }
		> = {};
		const record: RequestListener = (request, response) => {
			seen[`${request.headers.host} ${request.url}`] = {
				method: request.method,
				key: request.headers["x-api-key"],
				type: request.headers["content-type"],
				cookie: request.headers.cookie,
			};
			response.end("ok");
		};
		const other = await listen(record);
		const api = await listen((request, response) => {
			const location = {
				"/v1/moved": "/v1/here",
				"/v1/away": `${other.url}/landing`,
				"/v1/away-overridden": `${other.url}/landing-overridden`,
				"/v1/away-cookie": `${other.url}/landing-cookie`,
				"/v1/created": "/v1/result",
			}[request.url ?? ""];
			if (location === undefined) {
				return record(request, response);
			}
			response.writeHead(request.url === "/v1/created" ? 303 : 302, { location }).end();
		});
		const acme = defineApi({ spec, baseUrl: `${api.url}/v1` }).auth(() => ({
			"X-Api-Key": "secret",
		}));
		const app = new Crust("tool").extend(acme.extension).add(
			defineCommand("probe", {}, (command) =>
				command.use(acme.client).action(async ({ ctx, stdout }) => {
					const client = await ctx.api;
					for (const response of [
						await client.fetch("/moved"),
						await client.fetch("/away"),
						await client.fetch("/away-overridden", { headers: { "X-Api-Key": "override" } }),
						await client.fetch("/away-cookie", { headers: { Cookie: "session=secret" } }),
						await client.fetch("/created", {
							method: "POST",
							body: "{}",
							headers: { "content-type": "application/json" },
						}),
					]) {
						stdout(`${response.status} ${await response.text()}`);
					}
				}),
			),
		);
		try {
			const { stdout, stderr } = await captureExecute(app, ["probe"]);

			expect({ stdout, stderr }).toEqual({
				stdout: "200 ok\n200 ok\n200 ok\n200 ok\n200 ok\n",
				stderr: "",
			});
		} finally {
			api.close();
			other.close();
		}
		const apiHost = new URL(api.url).host;
		expect(seen).toEqual({
			[`${apiHost} /v1/here`]: { method: "GET", key: "secret" },
			[`${new URL(other.url).host} /landing`]: { method: "GET" },
			[`${new URL(other.url).host} /landing-overridden`]: { method: "GET" },
			[`${new URL(other.url).host} /landing-cookie`]: { method: "GET" },
			[`${apiHost} /v1/result`]: { method: "GET", key: "secret" },
		});
	});

	it("drops from a caller's own headers, on a redirect to another origin, only what fetch drops", async () => {
		const calls = stubFetch(({ url }) =>
			url.startsWith("https://api.example.com/")
				? new Response(null, { status: 302, headers: { location: "https://other.example.com/" } })
				: new Response("{}"),
		);
		const app = new Crust("tool").extend(
			defineApi({ spec, baseUrl: "https://api.example.com/v1/" }).extension,
		);
		const { exitCode } = await captureExecute(app, [
			"api",
			"/away",
			...["Authorization: a", "Cookie: c", "Proxy-Authorization: p", "X-Api-Key: mine"].flatMap(
				(header) => ["-H", header],
			),
		]);

		expect(exitCode).toBe(0);
		expect(
			calls.map(({ url, headers }) => [
				url,
				headers.authorization,
				headers.cookie,
				headers["proxy-authorization"],
				headers["x-api-key"],
			]),
		).toEqual([
			["https://api.example.com/v1/away", "a", "c", "p", "mine"],
			// A header of the caller's own goes on, as with `fetch()`; `.auth()` names one a credential.
			["https://other.example.com/", undefined, undefined, undefined, "mine"],
		]);
	});
});
