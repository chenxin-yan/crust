// The crustjs/openapi bridge: bearerAuth(auth.token) over an env token or a stored login,
// through a real api client Context. The API is a stubbed global fetch; the authorization server is
// the scripted fetch of the token source.
import { rmSync } from "node:fs";

import { defineCommand, run } from "crustjs";
import { bearerAuth, defineApi } from "crustjs/openapi";
import type { ApiClient } from "crustjs/openapi";
import { captureExecute } from "crustjs/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { createAuth } from "../../src/client.ts";
import { AbortError, CredentialMismatchError, LoginRequiredError } from "../../src/errors.ts";
import { login, noKeyring, tokenWorld } from "../support/helpers.ts";
import type { TokenWorld } from "../support/helpers.ts";

interface ApiCall {
	url: string;
	authorization: string | null;
}

const roots: Array<string> = [];

// createAuth() uses the OS keyring by default; no test here reaches the real one.
beforeEach(noKeyring);

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	for (const root of roots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

function world(options: Parameters<typeof tokenWorld>[0] = {}): TokenWorld {
	const created = tokenWorld(options);
	roots.push(created.root);
	return created;
}

/** Stubs the API: `respond` answers each request, which is recorded. */
function stubApi(respond: (call: ApiCall) => Response | Promise<Response>): Array<ApiCall> {
	const calls: Array<ApiCall> = [];
	vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
		const call = { url: url.href, authorization: new Headers(init.headers).get("authorization") };
		calls.push(call);
		return respond(call);
	});
	return calls;
}

function authFor(w: TokenWorld, env: string) {
	return createAuth({
		app: w.app,
		issuer: w.issuer,
		clientId: "cli",
		apiOrigins: w.identity.apiOrigins,
		fetch: w.fetch,
		env,
	});
}

/**
 * Runs `use` with the `api` Context of a CLI whose `auth` is `bearerAuth(auth.token)`, for the
 * login of `w` and the `ACME_TOKEN` variable set to `envToken` (blank: unset).
 */
async function withApi(
	w: TokenWorld,
	use: (api: ApiClient) => Promise<void>,
	options: { baseUrl?: string; envToken?: string; signal?: AbortSignal } = {},
) {
	vi.stubEnv("ACME_TOKEN", options.envToken ?? "");
	const auth = authFor(w, "ACME_TOKEN");
	const acme = defineApi({
		spec: { openapi: "3.1.0", paths: {} },
		baseUrl: options.baseUrl ?? "https://api.example.com/v1",
	}).auth(bearerAuth(auth.token));
	const app = defineCommand("acme")
		.extend(acme.extension)
		.add(
			defineCommand("call")
				.use(acme.client)
				.action(async ({ ctx }) => {
					await use(await ctx.api);
				}),
		);
	const outcome = await run(app, ["call"], undefined, { signal: options.signal });
	if (outcome.status === "failed") {
		throw outcome.error;
	}
}

const unauthorized = () => new Response("expired", { status: 401 });

const getMe = async (api: ApiClient) => {
	await api.fetch("/me");
};

describe("bearer tokens for the API", () => {
	it.each(["https://api.example.com/v1", "https://api.example.com:443/v1"])(
		"sends the token to %s, whose origin is the login's",
		async (baseUrl) => {
			const w = world();
			await login(w.source(), { expiresAt: undefined });
			const calls = stubApi(() => new Response("{}"));
			await withApi(w, getMe, { baseUrl });
			expect(calls.map((call) => call.authorization)).toEqual(["Bearer AT1"]);
			expect(w.requests).toEqual([]);
		},
	);

	it.each([
		"https://eu.api.example.com/v1",
		"https://api.example.com.evil.example/v1",
		"https://api.example.com@evil.example/v1",
		"http://api.example.com/v1",
		"https://api.example.com:8443/v1",
		"https://api.example.com./v1",
	])("sends nothing to %s, whose origin is not the login's", async (baseUrl) => {
		const w = world();
		await login(w.source(), { expiresAt: undefined });
		const calls = stubApi(() => new Response("{}"));
		await expect(withApi(w, getMe, { baseUrl })).rejects.toBeInstanceOf(CredentialMismatchError);
		expect(calls).toEqual([]);
		expect(w.requests).toEqual([]);
	});

	it("uses the mounted service's login on generated commands, including a renamed copy", async () => {
		const spec = {
			openapi: "3.1.0",
			paths: {
				"/me": { get: { operationId: "whoami", responses: { "200": { description: "OK" } } } },
			},
		};
		const w = world();
		await login(w.source(), { accessToken: "stored", expiresAt: undefined });
		const service = (name: string, env: string) =>
			defineApi({ spec, baseUrl: `https://api.example.com/${name}` })
				.auth(bearerAuth(authFor(w, env).token))
				.command(name);
		const east = service("east", "EAST_TOKEN");
		const west = service("west", "WEST_TOKEN");
		const parent = defineApi({ spec, baseUrl: "https://api.example.com/parent" });
		const app = defineCommand("suite").provide(parent.client()).add(east, west, east.as("mirror"));
		const calls = stubApi(() => Response.json({}));
		// West has only the stored login. Reusing east must resolve its env token again.
		vi.stubEnv("WEST_TOKEN", "");
		for (const name of ["east", "west", "mirror"]) {
			vi.stubEnv("EAST_TOKEN", name);
			const result = await captureExecute(app, [name, "whoami"]);
			expect(result.exitCode, result.stderr).toBe(0);
		}
		expect(calls).toEqual([
			{ url: "https://api.example.com/east/me", authorization: "Bearer east" },
			{ url: "https://api.example.com/west/me", authorization: "Bearer stored" },
			{ url: "https://api.example.com/east/me", authorization: "Bearer mirror" },
		]);
	});

	it("sends no token after a redirect to another origin, and never one in a URL", async () => {
		const w = world();
		await login(w.source(), { accessToken: "SENTINEL_AT_1", expiresAt: undefined });
		const calls = stubApi(({ url }) =>
			url.startsWith("https://api.example.com")
				? new Response(null, { status: 302, headers: { location: "https://files.example/x" } })
				: new Response("{}"),
		);
		await withApi(w, async (api) => {
			await api.fetch("/download");
		});
		expect(calls).toEqual([
			{ url: "https://api.example.com/v1/download", authorization: "Bearer SENTINEL_AT_1" },
			{ url: "https://files.example/x", authorization: null },
		]);
		for (const { url } of calls) {
			expect(url).not.toContain("SENTINEL");
			expect(new URL(url).searchParams.has("access_token")).toBe(false);
		}
	});

	it("refreshes once on a 401 and replays the request; a second 401 is returned", async () => {
		const w = world();
		await login(w.source(), { expiresAt: undefined });
		const calls = stubApi(unauthorized);
		const statuses: Array<number> = [];
		await withApi(w, async (api) => {
			statuses.push((await api.fetch("/me")).status);
		});
		expect(statuses).toEqual([401]);
		expect(calls.map((call) => call.authorization)).toEqual(["Bearer AT1", "Bearer AT2"]);
		expect(w.tokenRequests()).toHaveLength(1);
	});

	it("pages after a refresh use the new token; parallel 401s share one refresh", async () => {
		const w = world();
		await login(w.source(), { expiresAt: undefined });
		const cancel = vi.spyOn(ReadableStream.prototype, "cancel");
		const calls = stubApi(({ authorization }) =>
			authorization === "Bearer AT1" ? unauthorized() : new Response("{}"),
		);
		await withApi(w, async (api) => {
			const responses = await Promise.all(
				Array.from({ length: 10 }, (_, page) => api.fetch(`/users?page=${page}`)),
			);
			expect(responses.map((response) => response.status)).toEqual(Array(10).fill(200));
			await api.fetch("/users?page=10");
		});
		expect(w.tokenRequests()).toHaveLength(1);
		expect(calls.filter((call) => call.authorization === "Bearer AT2")).toHaveLength(11);
		expect(cancel).toHaveBeenCalledTimes(10);
	});

	it("never refreshes an environment token, a caller's Authorization, or a 401 from another origin", async () => {
		const w = world();
		await login(w.source(), { expiresAt: undefined });
		const calls = stubApi(({ url }) =>
			url.endsWith("/moved")
				? new Response(null, { status: 302, headers: { location: "https://other.example/x" } })
				: unauthorized(),
		);
		await withApi(
			w,
			async (api) => {
				expect((await api.fetch("/me")).status).toBe(401);
			},
			{ envToken: "ENV_TOKEN" },
		);
		await withApi(w, async (api) => {
			await api.fetch("/me", { headers: { authorization: "Bearer mine" } });
			await api.fetch("/moved");
		});
		expect(calls.map((call) => call.authorization)).toEqual([
			"Bearer ENV_TOKEN",
			"Bearer mine",
			"Bearer AT1",
			null,
		]);
		expect(w.tokenRequests()).toHaveLength(0);
	});

	it("an abort during the refresh rejects without a retry", async () => {
		const controller = new AbortController();
		const w = world({
			token: () => {
				controller.abort();
				return new Promise<Response>(() => {});
			},
		});
		await login(w.source(), { expiresAt: undefined });
		const calls = stubApi(unauthorized);
		await expect(withApi(w, getMe, { signal: controller.signal })).rejects.toBeInstanceOf(
			AbortError,
		);
		expect(calls).toHaveLength(1);
	});

	it("never refreshes on a 403 or a 5xx", async () => {
		const w = world();
		await login(w.source(), { expiresAt: undefined });
		const calls = stubApi(
			({ url }) => new Response(null, { status: url.endsWith("/a") ? 403 : 503 }),
		);
		await withApi(w, async (api) => {
			await api.fetch("/a");
			await api.fetch("/b");
		});
		expect(calls).toHaveLength(2);
		expect(w.tokenRequests()).toHaveLength(0);
	});

	it("reading the Context and a public request resolve no credential", async () => {
		// Without a login, resolving a credential throws LoginRequiredError.
		const w = world();
		const calls = stubApi(() => new Response("{}"));
		await withApi(w, async (api) => {
			await api.fetch("/status", { auth: false });
		});
		expect(w.requests).toEqual([]);
		expect(calls).toEqual([{ url: "https://api.example.com/v1/status", authorization: null }]);
		await expect(withApi(w, getMe)).rejects.toBeInstanceOf(LoginRequiredError);
	});
});
