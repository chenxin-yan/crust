// A child process for tests/processes.test.ts, run under Node and Bun with XDG_STATE_HOME set:
// - `refresh <issuer> <app>`: prints the access token `get()` returns, or the error code;
// - `force <issuer> <app>`: the same for `forceRefresh()`;
// - `api <issuer> <app>`: GET <issuer>/api/me through bearerAuth() and a stored login; prints
//   the status, or the error code;
// - `hold <issuer> <app>`: takes the credential's identity lock, prints "locked" and waits;
// - `login <issuer> <app> <profile> <keyring file> <write delay ms> <deadline ms>`: logs in with
//   the keyring on, over a keyring kept in a file (each write appends a line to `<file>.writes`
//   first); prints "ok", or the error code. With the delay `hang`, a write puts its value in
//   `<file>.late` for the test to apply, and never finishes;
// - `login-hang <issuer> <app> <profile> <keyring file>`: the same, but prints "writing" and
//   waits forever once the login's file write is about to start;
// - `read <issuer> <app> <profile> <keyring file>`: prints the access token `get()` returns, or
//   the error code and reason;
// - `use <issuer> <app> <profile>`: remembers `<profile>` as current through a client with
//   profiles; prints "ok", or the error code;
// - `runtime`: real sockets: a refused token request on the runtime's own fetch, and a 401
//   retry and a cross-origin redirect through @crustjs/openapi. Prints one JSON report.
import { once } from "node:events";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { connect } from 'node:net';

import { run, Crust, defineCommand } from "@crustjs/core";
import { isJsonObject } from "@crustjs/utils/json";
import { bearerAuth, defineApi } from '@crustjs/openapi';
import type { BearerCredential } from '@crustjs/openapi';

import { createAuth } from "../../src/client.ts";
import { credentialStoreInternals } from "../../src/credentials.ts";
import { keyrings } from "../../src/keyring.ts";
import { createTokenSource, credentialStore, defineServers } from "../../src/oauth.ts";
import type { AccessToken, TokenSource } from "../../src/types.ts";
import { codeOf, portOf, reasonOf } from "./shared.ts";

const [
	mode,
	issuerArg,
	app = "acme",
	profile = "default",
	keyringFile,
	writeDelay = "0",
	deadlineMs,
] = process.argv.slice(2);

if (deadlineMs) {keyrings.deadlineMs = Number(deadlineMs);}
if (keyringFile) {
	keyrings.load = async () => ({
		kind: "bun-secrets",
		async get() {
			try {
				return readFileSync(keyringFile, "utf8") || undefined;
			} catch {
				return undefined;
			}
		},
		async set(_service, _name, value) {
			appendFileSync(`${keyringFile}.writes`, `${process.pid}\n`);
			if (writeDelay === "hang") {
				// Renamed into place: the test kills this process as soon as the file exists, so it must never exist empty.
				writeFileSync(`${keyringFile}.late.tmp`, value);
				renameSync(`${keyringFile}.late.tmp`, `${keyringFile}.late`);
				await new Promise(() => {});
			}
			await new Promise((resolve) => { setTimeout(resolve, Number(writeDelay)); });
			writeFileSync(keyringFile, value);
		},
	});
}

/** The issuer argument, which every mode but `runtime` takes. */
function requiredIssuer(): string {
	if (issuerArg === undefined) {
		throw new Error(`The mode ${mode} needs an issuer`);
	}
	return issuerArg;
}

function sourceFor(issuer: string) {
	const config = defineServers({
		servers: [{ issuer, clientId: "cli", allowInsecureLoopback: true }],
	});
	const store = credentialStore({
		app,
		lockTimeoutMs: 20_000,
		keyring: keyringFile ? {} : undefined,
	});
	return {
		store,
		source: createTokenSource({
			config,
			identity: { issuer, clientId: "cli", apiOrigins: [issuer], profile },
			store,
		}),
	};
}

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
	// No keep-alive: a pooled connection the server already closed makes the next request fail
	// with a reset, possibly after it was written (seen with Bun 1.4.4 under load), not a refusal.
	const server = createServer((request, response) => {
		response.setHeader("connection", "close");
		handler(request, response);
	}).listen(0, "127.0.0.1");
	await once(server, "listening");
	const port = portOf(server);
	return { server, port, origin: `http://127.0.0.1:${port}` };
}

/** Closes `server` and proves its port now refuses a TCP connect. */
async function shutDown(server: ReturnType<typeof createServer>, port: number) {
	server.closeAllConnections();
	await new Promise((resolve) => { server.close(resolve); });
	const socket = connect(port, "127.0.0.1");
	try {
		await once(socket, "connect");
		throw new Error(`port ${port} still accepts connections after close`);
	} catch (error) {
		if (codeOf(error) !== "ECONNREFUSED") {throw error;}
	} finally {
		socket.destroy();
	}
}

/** `bearerAuth()` over a token source, as the auth docs connect one. */
function bearer(source: TokenSource) {
	return bearerAuth(async ({ signal, baseUrl }) => {
		const credential = (stored: AccessToken): BearerCredential => ({
			value: stored.value,
			refresh: async (options) =>
				credential(
					await source.forceRefresh({ ...options, ifGeneration: stored.generation, baseUrl }),
				),
		});
		return credential(await source.get({ signal, baseUrl }));
	});
}

/** What a thrown value says about itself, for the diagnostic of the `runtime` mode. */
function described(error: unknown) {
	return error instanceof Error
		? { name: error.name, code: "code" in error ? error.code : undefined, message: error.message }
		: { message: String(error) };
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
	response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

if (mode === "refresh") {
	const { source } = sourceFor(requiredIssuer());
	try {
		console.log((await source.get()).value);
	} catch (error) {
		console.log(codeOf(error) ?? String(error));
	}
} else if (mode === "force") {
	const { source } = sourceFor(requiredIssuer());
	try {
		console.log((await source.forceRefresh()).value);
	} catch (error) {
		console.log(codeOf(error) ?? String(error));
	}
} else if (mode === "api") {
	const { source } = sourceFor(requiredIssuer());
	const acme = defineApi({
		spec: { openapi: "3.1.0", paths: {} },
		baseUrl: `${issuerArg}/api`,
	}).auth(bearer(source));
	const cli = new Crust("acme")
		.extend(acme.extension)
		.add(
			defineCommand("call", {}, (command) =>
				command
					.use(acme.client)
					.action(async ({ ctx }) => (await (await ctx.api).fetch("/me")).status),
			),
		);
	const outcome = await run(cli, ["call"]);
	console.log(
		outcome.status === "completed"
			? outcome.result
			: outcome.status === "failed"
				? (codeOf(outcome.error) ?? String(outcome.error))
				: outcome.status,
	);
} else if (mode === "login" || mode === "login-hang") {
	const { store, source } = sourceFor(requiredIssuer());
	if (mode === "login-hang") {
		credentialStoreInternals(store).update = async () => {
			console.log("writing");
			return new Promise(() => {});
		};
	}
	try {
		await (
			await source.beginLogin()
		).commit({
			accessToken: `AT_${profile}`,
			refreshToken: `RT_${profile}`,
			tokenType: "Bearer",
			expiresAt: undefined,
			scope: undefined,
		});
		console.log("ok");
	} catch (error) {
		console.log(codeOf(error) ?? String(error));
	}
} else if (mode === "read") {
	const { source } = sourceFor(requiredIssuer());
	try {
		console.log((await source.get()).value);
	} catch (error) {
		const code = codeOf(error);
		console.log(code === undefined ? String(error) : `${code}:${reasonOf(error)}`);
	}
} else if (mode === "use") {
	const auth = createAuth({
		app,
		issuer: requiredIssuer(),
		clientId: "cli",
		apiOrigins: [requiredIssuer()],
		allowInsecureLoopback: true,
		profiles: {},
	});
	try {
		await auth.profiles.use(profile);
		console.log("ok");
	} catch (error) {
		console.log(codeOf(error) ?? String(error));
	}
} else if (mode === "hold") {
	const { store, source } = sourceFor(requiredIssuer());
	await credentialStoreInternals(store).lockIdentity(source.key, async () => {
		console.log("locked");
		await new Promise(() => {});
	});
} else if (mode === "runtime") {
	// A server on one origin: the authorization server (AT2) and the API (401 for AT1, and a
	// redirect to another origin for /moved).
	const offsite = await listen((request, response) => {
		sendJson(response, 200, { authorization: request.headers.authorization ?? null });
	});
	let tokenPosts = 0;
	const seen: Array<string | null> = [];
	const as = await listen((request, response) => {
		if (request.url === "/token") {
			tokenPosts += 1;
			sendJson(response, 200, { access_token: "AT2", token_type: "Bearer", expires_in: 3600 });
		} else if (request.url?.startsWith("/.well-known/")) {
			sendJson(response, 200, {
				issuer: as.origin,
				token_endpoint: `${as.origin}/token`,
				code_challenge_methods_supported: ["S256"],
			});
		} else if (request.url === "/api/moved") {
			response.writeHead(302, { location: `${offsite.origin}/x` }).end();
		} else {
			seen.push(request.headers.authorization ?? null);
			sendJson(response, request.headers.authorization === "Bearer AT1" ? 401 : 200, {});
		}
	});
	const { store, source } = sourceFor(as.origin);
	const commit = async (expiresAt: number | undefined) =>
		(await source.beginLogin()).commit({
			accessToken: "AT1",
			refreshToken: "RT1",
			tokenType: "Bearer",
			expiresAt,
			scope: undefined,
		});
	await commit(undefined);
	const acme = defineApi({
		spec: { openapi: "3.1.0", paths: {} },
		baseUrl: `${as.origin}/api`,
	}).auth(bearer(source));
	const cli = new Crust("acme")
		.extend(acme.extension)
		.add(
			defineCommand("call", {}, (command) =>
				command.use(acme.client).action(async ({ ctx }) => {
					const api = await ctx.api;
					const me = (await api.fetch("/me")).status;
					const moved = await (await api.fetch("/moved")).json();
					return { me, moved };
				}),
			),
		);
	const outcome = await run(cli, ["call"]);
	const result = outcome.status === "completed" ? outcome.result : outcome.status;
	const api = { result, seen, tokenPosts };

	// The server is gone, so the runtime's own fetch fails to connect: nothing was sent.
	await commit(Date.now() - 1);
	await shutDown(as.server, as.port);
	await shutDown(offsite.server, offsite.port);
	// Records what the runtime's fetch threw, so an unexpected outcome explains itself.
	const runtimeFetch = globalThis.fetch;
	const fetchErrors: Array<unknown> = [];
	const fetchStatuses: Array<number> = [];
	const postsBefore = tokenPosts;
	const started = Date.now();
	globalThis.fetch = Object.assign(
		async (...args: Parameters<typeof fetch>) => {
			try {
				const response = await runtimeFetch(...args);
				fetchStatuses.push(response.status);
				return response;
			} catch (error) {
				fetchErrors.push(error);
				throw error;
			}
		},
		runtimeFetch,
	);
	const refused = await source.get().catch(codeOf);
	const document = await credentialStoreInternals(store).read();
	const record = document?.records[source.key];
	// An undefined diagnostic is left out of the JSON.
	const diagnostic =
		refused === "refresh-failed"
			? undefined
			: {
					ms: Date.now() - started,
					tokenPostsAfterClose: tokenPosts - postsBefore,
					fetchStatuses,
					fetchErrors: fetchErrors.map((error) => ({
						...described(error),
						cause:
							error instanceof Error && error.cause !== undefined
								? described(error.cause)
								: undefined,
					})),
				};
	console.log(
		JSON.stringify({
			api,
			refused,
			markCleared: !isJsonObject(record) || record.refreshInProgress === undefined,
			diagnostic,
		}),
	);
}
