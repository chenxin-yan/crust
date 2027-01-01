import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { JsonObject } from "@crustjs/utils/json";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { confirmation } from "../../src/extensions/index.ts";
import { snapshot, run, defineCommand, defineContext } from "../../src/index.ts";
import type { CommandSnapshot } from "../../src/index.ts";
import { bearerAuth } from "../../src/openapi/bearer-auth.ts";
import { apiCommand, defineApi } from "../../src/openapi/define-api.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { runBuildHooks } from "../support/build-hooks.ts";
import { defined } from "../support/helpers.ts";
import { tempDir } from "../support/openapi.ts";

const spec = {
	openapi: "3.1.0",
	paths: {
		"/users/{id}": {
			parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
			get: {
				operationId: "getUser",
				tags: ["Users"],
				summary: "Get a user",
				responses: { "200": { description: "OK" } },
			},
			delete: {
				operationId: "deleteUser",
				tags: ["Users"],
				summary: "Delete a user",
				deprecated: true,
				responses: { "204": { description: "Deleted" } },
			},
		},
	},
};

/** The paths of the generated commands, sorted, from the app's snapshot. */
async function commandPaths(handle: Pick<ReturnType<typeof defineApi>, "command">) {
	const app = handle.command("acme");
	const paths: Array<string> = [];
	const walk = (node: CommandSnapshot, prefix: string) => {
		for (const [name, child] of Object.entries(node.subCommands)) {
			if (child.extension !== undefined) {
				continue;
			}
			const path = prefix === "" ? name : `${prefix} ${name}`;
			if (child.hasAction) {
				paths.push(path);
			}
			walk(child, path);
		}
	};
	walk(await snapshot(app), "");
	return paths.toSorted();
}

describe("defineApi() chain", () => {
	it("returns a new frozen handle from every method, leaving the previous one unchanged", async () => {
		const base = defineApi({ spec, baseUrl: "https://api.example.com" });
		const account = defineContext("account").setup(() => "acc");
		const next = [
			base.use(account),
			base.auth(() => undefined),
			base.onConfirm(() => {}),
			base.each(() => undefined),
			base.override({}),
			base.add(
				"users",
				defineCommand("purge").action(() => {}),
			),
		];

		for (const handle of [base, ...next]) {
			expect(Object.isFrozen(handle)).toBe(true);
		}
		expect(new Set([base, ...next]).size).toBe(next.length + 1);
		expect(await commandPaths(base)).toEqual(["users get-user"]);
	});

	it("replaces .each(), appends .override() per top-level field, and defaults exclude to deprecated", async () => {
		const base = defineApi({ spec, baseUrl: "https://api.example.com" });
		const replaced = base.each(() => ({ group: "people" })).each(() => ({ name: "rule" }));
		const overridden = replaced
			.override({ getUser: { name: "show", group: "accounts" } })
			.override({ getUser: { group: undefined }, deleteUser: { exclude: false } });

		expect(await commandPaths(replaced)).toEqual(["users rule"]);
		// The second entry's `group: undefined` drops the first's, so the default applies again.
		expect(await commandPaths(overridden)).toEqual(["users rule", "users show"]);
	});
});

describe("defineApi() options", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it.each(["api.example.com/v1", "localhost:8080", "ftp://example.com"])(
		"rejects the baseUrl %j, which is not http(s), naming the option and the value",
		(baseUrl) => {
			expect(() => defineApi({ spec, baseUrl })).toThrow(
				`defineApi: \`baseUrl\` must be an http: or https: URL, such as "https://api.example.com/v1"; got ${JSON.stringify(baseUrl)}`,
			);
			// A definition check: built CLIs leave it out, as core's do.
			vi.stubGlobal("__CRUST_BUILT__", true);
			expect(() => defineApi({ spec, baseUrl })).not.toThrow();
		},
	);

	it("sends every request, a redirect's and a 401's replay too, through its own fetch", async () => {
		vi.stubGlobal("fetch", () => {
			throw new Error("the global fetch was called");
		});
		const sent: Array<string> = [];
		const fetch = async (url: URL, init: RequestInit) => {
			const authorization = new Headers(init.headers).get("authorization");
			sent.push(`${url.pathname} ${authorization} ${init.redirect}`);
			if (url.pathname === "/old/1") {
				return new Response(null, { status: 301, headers: { location: "/users/1" } });
			}
			return authorization === "Bearer new"
				? Response.json({ id: "1" })
				: new Response(null, { status: 401 });
		};
		const acme = defineApi({
			command: apiCommand,
			spec,
			baseUrl: "https://api.example.com",
			fetch,
		}).auth(() => ({
			headers: { authorization: "Bearer old" },
			retry: async () => ({ headers: { authorization: "Bearer new" } }),
		}));

		const { stdout, exitCode } = await captureExecute(
			defineCommand("acme").extend(acme.extension),
			["api", "/old/1"],
		);

		expect({ stdout, exitCode }).toEqual({ stdout: '{"id":"1"}', exitCode: 0 });
		expect(sent).toEqual([
			"/old/1 Bearer old manual",
			"/users/1 Bearer old manual",
			"/users/1 Bearer new manual",
		]);
	});
});

const build = (handle: Pick<ReturnType<typeof defineApi>, "command">) =>
	runBuildHooks(handle.command("acme"));

describe("crust build checks the handle", () => {
	const clash = {
		openapi: "3.1.0",
		paths: {
			"/a": {
				get: {
					operationId: "listUsers",
					tags: ["users"],
					summary: "A",
					responses: { "200": { description: "OK" } },
				},
			},
			"/b": {
				get: {
					operationId: "users-list-users",
					tags: ["users"],
					summary: "B",
					responses: { "200": { description: "OK" } },
				},
			},
			"/upload": {
				post: {
					operationId: "upload",
					summary: "Upload",
					requestBody: {
						required: true,
						content: { "multipart/form-data": { schema: { type: "object" } } },
					},
					responses: { "201": { description: "Created" } },
				},
			},
		},
	};

	it("fails for a problem configuration must settle, naming it with its fix", async () => {
		const acme = defineApi({ spec: clash, baseUrl: "https://api.example.com" });

		expect((await build(acme)).error).toBe(
			[
				'Extension "crust:openapi" build failed: defineApi: 1 problem needs a decision before this CLI can be built.',
				"",
				'  GET /b: the command "users list-users" is also the command of GET /a (listUsers)',
				"    fix: Set `group` or `name` in the override of one of them",
			].join("\n"),
		);
	});

	it("passes once an override settles it, and for an operation it skips", async () => {
		const settled = defineApi({ spec: clash, baseUrl: "https://api.example.com" }).override({
			"users-list-users": { name: "list-b" },
		});

		expect(await build(settled)).toEqual({
			files: new Map(),
			stderr: expect.stringContaining("2 generated, 0 excluded by policy, 0 deprecated, 1 skipped"),
		});
	});

	it("counts each route once and gives one example and fix per skip reason", async () => {
		const service = defineApi({
			baseUrl: "https://api.example.com",
			spec: {
				openapi: "3.1.0",
				paths: {
					...spec.paths,
					"/old": { get: { deprecated: true }, post: { operationId: "old", deprecated: true } },
					"/anonymous": { get: {}, post: {} },
					"/duplicate": { get: { operationId: "shared" }, put: { operationId: "shared" } },
				},
			},
		})
			.each(({ id }) => ({ exclude: id === "getUser" ? true : undefined }))
			.override({ deleteUser: { exclude: false } });
		const app = defineCommand("suite").add(service.command("acme"));

		expect(await runBuildHooks(app)).toEqual({
			files: new Map(),
			stderr: [
				"OpenAPI · suite acme: 1 generated, 1 excluded by policy, 2 deprecated, 4 skipped",
				"  missing-operation-id (2): GET /anonymous has no operationId, so it gets no command",
				"    fix: Add a unique operationId to the operation in the spec",
				'  duplicate-operation-id (2): GET /duplicate shares the operationId "shared" with PUT /duplicate',
				"    fix: Give each operation a unique operationId in the spec",
				"  no-success-response (2): GET /duplicate has no 2xx response",
				"    fix: Add a 2xx response to the operation in the spec, or set `exclude: true` in its override",
				"",
			].join("\n"),
		});
	});

	it("checks nothing for an app that never takes the commands, also with its own command at a generated path", async () => {
		const accountSpec = {
			openapi: "3.1.0",
			paths: {
				"/health": {
					get: {
						operationId: "health",
						summary: "Health",
						responses: { "200": { description: "OK" } },
					},
				},
				"/delete": {
					delete: {
						operationId: "deleteAccount",
						summary: "Delete",
						responses: { "204": { description: "Deleted" } },
					},
				},
			},
		};
		const acme = defineApi({ spec: accountSpec, baseUrl: "https://api.example.com" }).override({
			deleteAccount: { confirm: "Delete?" },
		});
		const health = defineCommand("health").action(() => {});

		expect(await runBuildHooks(defineCommand("acme").extend(acme.extension).add(health))).toEqual({
			files: new Map(),
		});
		// A nested service command checks its operations, even below an unrelated host command.
		const nested = defineCommand("acme").add(health, acme.command("remote"));
		expect((await runBuildHooks(nested)).error).toContain(
			"DELETE /delete: the override sets `confirm`, but the handle has no `.onConfirm()` handler",
		);
	});

	it("lets nothing of a skipped operation fail the build, not even its input names", async () => {
		const names = ["notificationUrl", "notification_url"].map((name) => ({
			name,
			in: "query",
			schema: { type: "string" },
		}));
		const upload = (extra: JsonObject = {}) => ({
			openapi: "3.1.0",
			paths: {
				"/upload": {
					post: {
						operationId: "upload",
						summary: "Upload",
						parameters: names,
						requestBody: {
							required: true,
							content: { "multipart/form-data": { schema: { type: "object" } } },
						},
						responses: { "200": { description: "OK" } },
					},
				},
				...extra,
			},
		});
		const skipped = defineApi({
			command: apiCommand,
			spec: upload(),
			baseUrl: "https://api.example.com",
		}).override({
			upload: { confirm: "Sure?", expect: { method: "PUT", path: "/upload" } },
		});
		const app = skipped.command("acme");
		const generatable = defineApi({
			spec: upload({
				"/notify": {
					get: {
						operationId: "notify",
						summary: "Notify",
						parameters: names,
						responses: { "200": { description: "OK" } },
					},
				},
			}),
			baseUrl: "https://api.example.com",
		});

		expect(await runBuildHooks(app)).toEqual({
			files: new Map(),
			stderr: expect.stringContaining("unsupported-body-type (1): POST /upload"),
		});
		expect(Object.keys((await snapshot(app)).subCommands)).toEqual(["api"]);
		expect((await captureExecute(app, ["api", "--list"])).stdout).toBe(
			"POST /upload upload Upload [unavailable: unsupported-body-type]\n",
		);
		expect((await build(generatable)).error).toBe(
			[
				'Extension "crust:openapi" build failed: defineApi: 1 problem needs a decision before this CLI can be built.',
				"",
				'  GET /notify: query parameter "notificationUrl" and query parameter "notification_url" share the input name "notification-url"',
				"    fix: Set `flagName` for one of them in the operation's override",
			].join("\n"),
		);
	});

	const swagger = { swagger: "2.0", paths: { "/users": { get: { operationId: "listUsers" } } } };

	it("skips generation checks for the standalone raw command", async () => {
		const file = join(tempDir(), "acme.openapi.json");
		writeFileSync(file, JSON.stringify(clash));
		const unhandled = defineApi({
			command: apiCommand,
			spec: clash,
			baseUrl: "https://api.example.com",
		}).override({
			"users-list-users": { name: "list-b" },
			listUsers: { confirm: "Sure?" },
		});
		const apiOnly = (handle: typeof unhandled) =>
			runBuildHooks(defineCommand("acme").extend(handle.extension));

		expect(
			await apiOnly(
				defineApi({
					command: apiCommand,
					spec: pathToFileURL(file),
					baseUrl: "https://api.example.com",
				}),
			),
		).toEqual({ files: new Map([["openapi/spec.json", JSON.stringify(clash)]]) });
		expect(
			await apiOnly(
				defineApi({ command: apiCommand, spec: swagger, baseUrl: "https://api.example.com" }),
			),
		).toEqual({ files: new Map() });
		expect(await apiOnly(unhandled)).toEqual({ files: new Map() });
		// The same handles fail once the app holds their commands.
		expect((await build(unhandled)).error).toContain("GET /a: the override sets `confirm`");
	});

	it("fails for an override's paginate on a result that is not a list", async () => {
		const acme = defineApi({ spec: clash, baseUrl: "https://api.example.com" }).override({
			"users-list-users": { name: "list-b" },
			listUsers: { paginate: () => undefined },
		});

		expect((await build(acme)).error).toContain(
			"GET /a: the override sets `paginate`, but its result after `unwrap` is not a list",
		);
	});

	it("fails for a document no command can come from", async () => {
		const acme = defineApi({ spec: swagger, baseUrl: "https://api.example.com" });

		expect((await build(acme)).error).toContain(
			"Only OpenAPI 3.0 and 3.1 documents are supported; this one is",
		);
	});
});

/** The `authorization` header of each request sent. */
function stubFetch() {
	const sent: Array<string | null> = [];
	vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
		sent.push(new Headers(init.headers).get("authorization"));
		return init.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({});
	});
	return sent;
}

/** The `--profile` flag's Context, which `auth` reads; `setup` counts its set-ups. */
function profileContext() {
	const setup = vi.fn(({ flags }: { flags: { profile?: string | undefined } }) => flags.profile);
	const profile = defineContext("profile")
		.flags({ profile: { type: "string", description: "Account to use" } })
		.setup(setup);
	return { profile, setup };
}

describe(".auth() reads the Contexts .use()d before it", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const authSpec = {
		openapi: "3.1.0",
		paths: {
			"/zones": {
				get: {
					operationId: "listZones",
					tags: ["Zones"],
					responses: { "200": { description: "OK" } },
				},
				delete: {
					operationId: "deleteZones",
					tags: ["Zones"],
					responses: { "204": { description: "Deleted" } },
				},
			},
			"/status": {
				get: {
					operationId: "getStatus",
					security: [],
					responses: { "200": { description: "OK" } },
				},
			},
		},
	};
	const baseUrl = "https://api.example.com";

	/**
	 * The documented app: `auth` reads `--profile`; `confirm` comes after `.auth()`, for
	 * `.onConfirm()` only; an app command that uses the client is added to a generated group, and
	 * another uses it at the root.
	 */
	function profileApp() {
		const sent = stubFetch();
		const { profile, setup } = profileContext();
		const resolve = vi.fn(async ({ ctx }: { ctx: { profile: Promise<string | undefined> } }) => ({
			value: `token-${(await ctx.profile) ?? "default"}`,
		}));
		const api = defineApi({ command: apiCommand, spec: authSpec, baseUrl })
			.use(profile)
			.auth(bearerAuth(resolve));
		const whoami = defineCommand("whoami")
			.use(api.client)
			.action(async ({ ctx }) => {
				const client = await ctx.api;
				await client.call("listZones");
				await client.fetch("/zones");
			});
		const acme = api
			.use(confirmation)
			.onConfirm(async (ctx, message) => (await ctx.confirm)(message))
			.override({ deleteZones: { confirm: "Delete every zone?" } })
			.add("zones", whoami);
		const app = acme.command(
			defineCommand("acme")
				.provide(profile())
				.extend(confirmation())
				.add(
					defineCommand("me")
						.use(acme.client)
						.action(async ({ ctx }) => void (await ctx.api).fetch("/me")),
					defineCommand("base")
						.use(acme.client)
						.action(async ({ ctx }) => {
							expect((await ctx.api).baseUrl).toBe(baseUrl);
						}),
					defineCommand("hello").action(() => {}),
				),
		);
		return { app, sent, setup, resolve };
	}

	it("reaches auth from --profile for api <path>, a generated command and the client of app commands, once per invocation", async () => {
		const { app, sent, resolve } = profileApp();

		for (const argv of [
			["api", "/zones", "--profile", "work"],
			["zones", "list-zones", "--profile", "home"],
			["zones", "whoami", "--profile", "ci"],
			["me", "--profile", "dev"],
			["zones", "list-zones"],
		]) {
			expect((await captureExecute(app, argv)).exitCode, argv.join(" ")).toBe(0);
		}

		expect(sent).toEqual([
			"Bearer token-work",
			"Bearer token-home",
			"Bearer token-ci",
			"Bearer token-ci",
			"Bearer token-dev",
			"Bearer token-default",
		]);
		expect(resolve).toHaveBeenCalledTimes(5);
	});

	it("never calls auth, nor sets up its Contexts, for a public operation, api preview, or a command that only reads the client", async () => {
		const { app, sent, setup, resolve } = profileApp();

		expect((await captureExecute(app, ["get-status", "--profile", "work"])).exitCode).toBe(0);
		const preview = await captureExecute(app, [
			"api",
			"preview",
			"zones",
			"list-zones",
			"--",
			"--profile",
			"work",
		]);
		expect(preview.exitCode).toBe(0);
		expect(JSON.parse(preview.stdout)).toMatchObject({ method: "GET", url: `${baseUrl}/zones` });
		expect((await captureExecute(app, ["base", "--profile", "work"])).exitCode).toBe(0);

		expect(sent).toEqual([null]);
		expect(resolve).not.toHaveBeenCalled();
		expect(setup).not.toHaveBeenCalled();
	});

	it("previews each invocation's own request, also when runs share the caller's signal", async () => {
		const { app } = profileApp();
		const { signal } = new AbortController();
		const preview = async (target: [string, ...Array<string>]) => {
			const outcome = await run(app, ["api", "preview"], { args: { target } }, { signal });
			return outcome.status === "completed" && outcome.result.url;
		};

		expect(await preview(["zones", "list-zones"])).toBe(`${baseUrl}/zones`);
		expect(await preview(["/status"])).toBe(`${baseUrl}/status`);
		expect(await Promise.all([preview(["zones", "list-zones"]), preview(["get-status"])])).toEqual([
			`${baseUrl}/zones`,
			`${baseUrl}/status`,
		]);
	});

	it("puts the flags of the Contexts auth reads on the commands that use the client, and those .use()d after it on the generated commands only", async () => {
		const { app } = profileApp();
		const tree = await snapshot(app);
		const flagsOf = (...path: Array<string>) =>
			Object.keys(
				path.reduce((node, name) => defined(node.subCommands[name], `a subcommand "${name}"`), tree)
					.flags,
			);

		expect(flagsOf("zones", "delete-zones")).toEqual(expect.arrayContaining(["profile", "yes"]));
		for (const path of [["api"], ["zones", "whoami"], ["me"]]) {
			const flags = flagsOf(...path);
			expect(flags, path.join(" ")).toContain("profile");
			expect(flags, path.join(" ")).not.toContain("yes");
		}
		for (const path of [["hello"], ["api", "preview"]]) {
			expect(flagsOf(...path), path.join(" ")).not.toContain("profile");
		}
		expect((await captureExecute(app, ["hello", "--profile", "work"])).stderr).toContain(
			'Unknown flag "--profile"',
		);
	});

	it("replaces a previous .auth(), and sends no credentials without one", async () => {
		const sent = stubFetch();
		const plain = defineApi({ spec: authSpec, baseUrl });
		const first = vi.fn(() => ({ authorization: "first" }));
		const replaced = plain.auth(first).auth(() => ({ authorization: "second" }));
		for (const handle of [plain, replaced]) {
			const app = handle.command("acme");
			expect((await captureExecute(app, ["zones", "list-zones"])).exitCode).toBe(0);
		}

		expect(sent).toEqual([null, "second"]);
		expect(first).not.toHaveBeenCalled();
	});

	it("fails to run a command that uses the client of a handle before .auth() with a service configured after it", async () => {
		stubFetch();
		const { profile } = profileContext();
		const api = defineApi({ spec: authSpec, baseUrl });
		const me = defineCommand("me")
			.use(api.client)
			.action(async ({ ctx }) => void (await ctx.api).fetch("/me"));
		const acme = api
			.use(profile)
			.auth(async ({ ctx }) => ({ authorization: `${await ctx.profile}` }))
			.add("zones", me);
		const root = defineCommand("acme").provide(profile());

		// @ts-expect-error -- FIX_DEPENDENCY_TYPE: me uses the client from before .auth().
		const outcome = await run(defineCommand("suite").add(acme.command(root)), [
			"acme",
			"zones",
			"me",
		]);
		expect(outcome.status === "failed" && outcome.error).toMatchObject({
			code: "DEFINITION",
			message: expect.stringContaining(
				'Context "profile", used by a replacement provider on command "suite acme zones me", owns flags the command does not parse',
			),
		});
	});

	it("fails to run an app that does not provide a Context auth reads", async () => {
		const profile = defineContext("profile").setup(() => "work");
		const acme = defineApi({ spec: authSpec, baseUrl })
			.use(profile)
			.auth(async ({ ctx }) => ({ authorization: `Bearer ${await ctx.profile}` }));
		const app = defineCommand("suite").add(acme.command("acme"));

		// @ts-expect-error -- the service client requires profile for auth
		const outcome = await run(app, ["acme", "zones", "list-zones"]);
		expect(outcome.status === "failed" && outcome.error).toMatchObject({
			code: "DEFINITION",
			details: { subject: "context", name: "profile", reason: "missing-context" },
			message: expect.stringContaining('No provider for Context "profile" on command "suite acme"'),
		});
	});
});
