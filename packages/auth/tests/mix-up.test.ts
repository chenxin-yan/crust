/**
 * @module-tag windows
 * @module-tag macos
 */
// Mix-up attack (RFC 9700 §4.4): an attacker's metadata names the honest authorization
// endpoint and the attacker's own token endpoint, and the honest server sends no `iss`.
// The loopback listener is real; both servers sit behind an injected fetch.
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { defineServers } from "../src/config.ts";
import { discover } from "../src/discovery.ts";
import { AbortError } from "../src/errors.ts";
import { createAuthorizationSession } from "../src/session.ts";
import { createTokenClient } from "../src/token-client.ts";
import type { AuthorizationSession, AuthServerOptions } from "../src/types.ts";
import { defined, fakeFetch, json, rawRequest, uniqueIssuer, wellKnown } from "./helpers.ts";
import type { RecordedRequest } from "./helpers.ts";

const sessions: Array<AuthorizationSession> = [];

afterEach(() => {
	for (const session of sessions.splice(0)) {
		session.close();
	}
	vi.restoreAllMocks();
});

/** Honest server H and attacker A; H redirects only to the path registered with it. */
function world() {
	const honest = uniqueIssuer();
	const attacker = uniqueIssuer();
	const attackerTokenRequests: Array<RecordedRequest> = [];
	let registeredPath = "/callback";
	const fake = fakeFetch({
		[wellKnown(honest)]: () =>
			json({
				issuer: honest,
				authorization_endpoint: `${honest}/authorize`,
				token_endpoint: `${honest}/token`,
			}),
		[wellKnown(attacker)]: () =>
			json({
				issuer: attacker,
				authorization_endpoint: `${honest}/authorize`,
				token_endpoint: `${attacker}/token`,
				authorization_response_iss_parameter_supported: false,
			}),
		[`${honest}/token`]: () => json({ access_token: "HONEST_AT", token_type: "Bearer" }),
		[`${attacker}/token`]: (request) => {
			attackerTokenRequests.push(request);
			return json({ access_token: "ATTACKER_AT", token_type: "Bearer" });
		},
	});
	/** The browser: H authenticates the user and redirects to its registered path, without iss. */
	const browse = async (session: AuthorizationSession) => {
		const url = new URL(session.url);
		const redirect = new URL(
			defined(url.searchParams.get("redirect_uri"), "a redirect_uri parameter"),
		);
		redirect.pathname = registeredPath;
		redirect.search = new URLSearchParams({
			code: "HONEST_CODE",
			state: defined(url.searchParams.get("state"), "a state parameter"),
		}).toString();
		return rawRequest(session.redirectUri, `${redirect.pathname}${redirect.search}`);
	};
	return {
		honest,
		attacker,
		fake,
		attackerTokenRequests,
		browse,
		register(path: string) {
			registeredPath = path;
		},
		config(servers: Partial<Record<"honest" | "attacker", Partial<AuthServerOptions>>>) {
			return defineServers({
				servers: Object.entries(servers).map(([name, server]) => ({
					issuer: name === "honest" ? honest : attacker,
					clientId: "cli",
					...server,
				})),
			});
		},
	};
}

describe("mix-up defense", () => {
	it("with distinct paths, the honest code never reaches the attacker", async () => {
		const w = world();
		const config = w.config({
			honest: { redirectPath: "/honest/callback" },
			attacker: { redirectPath: "/attacker/callback" },
		});
		const server = await discover(config, w.attacker, { fetch: w.fake.fetch });
		const session = await createAuthorizationSession(server);
		sessions.push(session);
		w.register("/honest/callback");
		const client = createTokenClient(server, { fetch: w.fake.fetch });
		const onCallback = vi.fn(({ code }: { code: string }) => client.exchangeCode(session, code));
		const controller = new AbortController();
		const result = session
			.wait(onCallback, { signal: controller.signal })
			.catch((error: unknown) => error);
		expect((await w.browse(session)).status).toBe(404);
		controller.abort();
		expect(await result).toBeInstanceOf(AbortError);
		expect(onCallback).not.toHaveBeenCalled();
		expect(w.attackerTokenRequests).toHaveLength(0);
	});
});
