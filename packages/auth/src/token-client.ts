import { serverInternals } from "./discovery.ts";
import { OAuthConfigError, OAuthError, oauthErrorCode } from "./errors.ts";
import { jsonObject, oauthFailure, requestJson, REVOCATION_TIMEOUT_MS } from "./http.ts";
import type { Fetch, JsonResponse } from "./http.ts";
import { checkResources, checkScope } from "./params.ts";
import { sessionInternals } from "./session.ts";
import type { AuthServer, TokenClient, TokenSet } from "./types.ts";

const MAX_EXPIRES_IN_SECONDS = 10 * 365 * 24 * 60 * 60;
const INSPECT = Symbol.for("nodejs.util.inspect.custom");

/** What `toJSON()` and `util.inspect()` show of a {@link redacted} object. */
type RedactedView<T> = { [K in keyof T]: T[K] | "[Redacted]" };

/** A frozen copy of `fields` whose `toJSON()` and `util.inspect()` hide the `secrets`. */
export function redacted<T extends object>(fields: T, secrets: ReadonlyArray<keyof T>): T {
	const view = () => {
		const copy: RedactedView<T> = { ...fields };
		for (const key of secrets) {
			if (copy[key] !== undefined) {
				copy[key] = "[Redacted]";
			}
		}
		return copy;
	};
	return Object.freeze(
		Object.defineProperties({ ...fields }, { toJSON: { value: view }, [INSPECT]: { value: view } }),
	);
}

const createTokenSet = (fields: TokenSet): TokenSet =>
	redacted(fields, ["accessToken", "refreshToken"]);

/**
 * Validates a token response. Only the known fields are kept;
 * `id_token` and every other field are dropped unread.
 */
export function parseTokenResponse(response: JsonResponse, requestStart: number): TokenSet {
	if (response.status < 200 || response.status >= 300) {
		throw oauthFailure(response);
	}
	const body = jsonObject(response.body);
	if (!body) {
		throw new OAuthError("invalid_response", response.status);
	}
	if (body.error !== undefined) {
		throw new OAuthError(oauthErrorCode(body.error), response.status);
	}
	const { access_token, token_type, expires_in, refresh_token, scope } = body;
	const valid =
		typeof access_token === "string" &&
		access_token !== "" &&
		typeof token_type === "string" &&
		token_type.toLowerCase() === "bearer" &&
		(expires_in === undefined ||
			(typeof expires_in === "number" &&
				Number.isFinite(expires_in) &&
				expires_in > 0 &&
				expires_in <= MAX_EXPIRES_IN_SECONDS)) &&
		(refresh_token === undefined || (typeof refresh_token === "string" && refresh_token !== "")) &&
		(scope === undefined || typeof scope === "string");
	if (!valid) {
		throw new OAuthError("invalid_response", response.status);
	}
	return createTokenSet({
		accessToken: access_token,
		tokenType: "Bearer",
		expiresAt: expires_in === undefined ? undefined : requestStart + expires_in * 1000,
		refreshToken: refresh_token,
		scope,
	});
}

const encode = (value: string) => new URLSearchParams({ v: value }).toString().slice(2);

/** The headers of a token-endpoint request's client authentication. */
export interface ClientAuthHeaders {
	authorization?: string;
}

/**
 * Adds client authentication to a token-endpoint request: `client_id` in
 * the body for a public client, or HTTP Basic with the form-urlencoded id and secret.
 */
export function clientAuthentication(server: AuthServer, body: URLSearchParams): ClientAuthHeaders {
	const { clientSecret } = serverInternals(server);
	if (clientSecret === undefined) {
		body.set("client_id", server.clientId);
		return {};
	}
	const credentials = Buffer.from(`${encode(server.clientId)}:${encode(clientSecret)}`).toString(
		"base64",
	);
	return { authorization: `Basic ${credentials}` };
}

/** POSTs a form to a token-style endpoint: the endpoint URL is used exactly as configured. */
export function postForm(
	server: AuthServer,
	fetchImpl: Fetch,
	endpoint: string,
	body: URLSearchParams,
	options: { signal?: AbortSignal | undefined; timeoutMs?: number },
): Promise<JsonResponse> {
	const headers = {
		"content-type": "application/x-www-form-urlencoded",
		...clientAuthentication(server, body),
	};
	return requestJson(fetchImpl, endpoint, { method: "POST", headers, body }, options);
}

/** Creates the token-endpoint client of a discovered server. */
export function createTokenClient(
	server: AuthServer,
	options: { fetch?: Fetch | undefined } = {},
): TokenClient {
	serverInternals(server);
	const fetchImpl = options.fetch ?? fetch;
	const grant = async (body: URLSearchParams, signal: AbortSignal | undefined) => {
		const requestStart = Date.now();
		const response = await postForm(server, fetchImpl, server.tokenEndpoint, body, { signal });
		return parseTokenResponse(response, requestStart);
	};
	return Object.freeze({
		async exchangeCode(session, code, call = {}) {
			const { signal } = call;
			const internals = sessionInternals(session);
			if (session.server !== server) {
				throw new OAuthConfigError("server-mismatch", "The session belongs to another server");
			}
			if (typeof code !== "string" || code === "") {
				throw new OAuthConfigError("invalid-option", "code must be a non-empty string");
			}
			// One exchange per session, even after a failed one: the code may be spent.
			if (internals.exchanged) {
				throw new OAuthConfigError("already-used", "This session's code was already exchanged");
			}
			internals.exchanged = true;
			const body = new URLSearchParams({
				grant_type: "authorization_code",
				code,
				redirect_uri: session.redirectUri,
				code_verifier: internals.verifier,
			});
			for (const resource of internals.resource) {
				body.append("resource", resource);
			}
			return grant(body, signal);
		},
		async refresh(refreshToken, call = {}) {
			const { scope, resource, signal } = call;
			if (typeof refreshToken !== "string" || refreshToken === "") {
				throw new OAuthConfigError("invalid-option", "refreshToken must be a non-empty string");
			}
			const body = new URLSearchParams({
				grant_type: "refresh_token",
				refresh_token: refreshToken,
			});
			const checkedScope = checkScope(scope);
			if (checkedScope !== undefined) {
				body.set("scope", checkedScope);
			}
			for (const value of checkResources(resource)) {
				body.append("resource", value);
			}
			return grant(body, signal);
		},
		async revoke(token, call = {}) {
			const { tokenTypeHint, signal } = call;
			if (!server.revocationEndpoint) {
				throw new OAuthConfigError("unsupported", "The server has no revocation endpoint");
			}
			if (typeof token !== "string" || token === "") {
				throw new OAuthConfigError("invalid-option", "token must be a non-empty string");
			}
			const body = new URLSearchParams({ token });
			if (tokenTypeHint !== undefined) {
				body.set("token_type_hint", tokenTypeHint);
			}
			const response = await postForm(server, fetchImpl, server.revocationEndpoint, body, {
				signal,
				timeoutMs: REVOCATION_TIMEOUT_MS,
			});
			// RFC 7009 §2.2: 200 is success and the body is not read.
			if (response.status !== 200) {
				throw oauthFailure(response);
			}
		},
	} satisfies TokenClient);
}
