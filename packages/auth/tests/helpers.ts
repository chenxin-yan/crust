// Test doubles: a scripted authorization server behind an injected fetch, raw loopback
// requests (fetch() would normalize the paths these tests send), and unique issuers so the
// process-wide metadata cache never leaks between tests.
import { mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isErrnoException } from "@crustjs/utils/error";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { expect, vi } from "vite-plus/test";

import { defineServers } from "../src/config.ts";
import { credentialStore } from "../src/credentials.ts";
import type { CredentialsDocument } from "../src/credentials.ts";
import { discover } from "../src/discovery.ts";
import { OAuthConfigError } from "../src/errors.ts";
import type { Fetch } from "../src/http.ts";
import { keyrings } from "../src/keyring.ts";
import type { KeyringBackend, KeyringKind } from "../src/keyring.ts";
import { createTokenSource } from "../src/token-source.ts";
import type {
	AuthConfig,
	AuthServer,
	AuthServerOptions,
	Credential,
	CredentialIdentity,
	CredentialStore,
	CredentialStoreOptions,
	DeviceLoginPrompt,
	TokenSet,
	TokenSource,
	TokenSourceOptions,
} from "../src/types.ts";

export { portOf } from "./fixtures/shared.ts";

let counter = 0;

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}

/** A fresh https issuer the metadata cache has never seen. */
export function uniqueIssuer(path = ""): string {
	counter += 1;
	return `https://as-${counter}-${process.pid}.example${path}`;
}

/** The error `promise` rejects with; throws when it resolves, or rejects with something else. */
export async function rejection(promise: Promise<unknown>): Promise<Error> {
	return promise.then(
		() => {
			throw new Error("Expected a rejection");
		},
		(error: unknown) => {
			if (error instanceof Error) {
				return error;
			}
			throw error;
		},
	);
}

/** The form a request posts; empty when its body is not a form. */
export function formBody(init: RequestInit): URLSearchParams {
	// oxlint-disable-next-line @nkzw/no-instanceof -- `RequestInit.body` is the `BodyInit` union, and Node and Bun expose no brand predicate for `URLSearchParams`.
	return new URLSearchParams(init.body instanceof URLSearchParams ? init.body : "");
}

export interface RecordedRequest {
	url: string;
	method: string;
	headers: Headers;
	body: URLSearchParams;
}

type Handler = (request: RecordedRequest) => Response | Promise<Response>;

/** A JSON response. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}

export interface FakeFetch {
	fetch: Fetch;
	requests: Array<RecordedRequest>;
}

/**
 * A fetch that answers from `routes`, keyed by origin + path (the query is kept in the
 * recorded URL). Unrouted URLs answer 404. A pending handler rejects on the request's signal.
 */
export function fakeFetch(routes: Record<string, Handler>): FakeFetch {
	const requests: Array<RecordedRequest> = [];
	const fetchImpl: Fetch = (url, init) => {
		const recorded: RecordedRequest = {
			url,
			method: init.method ?? "GET",
			headers: new Headers(init.headers),
			body: formBody(init),
		};
		requests.push(recorded);
		const { origin, pathname } = new URL(url);
		const handler =
			routes[`${origin}${pathname}`] ?? (() => new Response("not found", { status: 404 }));
		return new Promise((resolve, reject) => {
			const signal = init.signal;
			if (signal?.aborted) {
				reject(signal.reason);
				return;
			}
			signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
			Promise.resolve()
				.then(() => handler(recorded))
				.then(resolve, reject);
		});
	};
	return { fetch: fetchImpl, requests };
}

/** Authorization server metadata fields; `undefined` leaves a field out of the JSON. */
export interface Metadata {
	[field: string]: JsonValue | undefined;
}

/** RFC 8414 metadata for `issuer`, endpoints on the issuer's origin. */
export function metadataFor(issuer: string, overrides: Metadata = {}): Metadata {
	const origin = new URL(issuer).origin;
	return {
		issuer,
		authorization_endpoint: `${origin}/authorize`,
		token_endpoint: `${origin}/token`,
		device_authorization_endpoint: `${origin}/device`,
		revocation_endpoint: `${origin}/revoke`,
		code_challenge_methods_supported: ["S256"],
		...overrides,
	};
}

/** The RFC 8414 well-known URL of an issuer without a path. */
export function wellKnown(issuer: string): string {
	return `${new URL(issuer).origin}/.well-known/oauth-authorization-server`;
}

/**
 * A discovered server for a fresh issuer, backed by `routes` (metadata is added). `extra`
 * servers make the config multi-server.
 */
export async function setupServer(
	options: {
		metadata?: Metadata;
		routes?: Record<string, Handler>;
		server?: Partial<AuthServerOptions>;
		others?: Array<AuthServerOptions>;
		allowCustomIssuers?: boolean;
	} = {},
): Promise<{ server: AuthServer; fetch: Fetch; requests: Array<RecordedRequest>; issuer: string }> {
	const issuer = options.server?.issuer ?? uniqueIssuer();
	const fake = fakeFetch({
		[wellKnown(issuer)]: () => json(metadataFor(issuer, options.metadata)),
		...options.routes,
	});
	const config = defineServers({
		servers: [{ issuer, clientId: "cli", ...options.server }, ...(options.others ?? [])],
		allowCustomIssuers: options.allowCustomIssuers,
	});
	const server = await discover(config, issuer, { fetch: fake.fetch });
	return { server, fetch: fake.fetch, requests: fake.requests, issuer };
}

export interface RawResponse {
	status: number;
	headers: Record<string, string | Array<string> | undefined>;
	body: string;
}

/** Sends one raw HTTP request to a loopback listener; `path` is sent byte for byte. */
export function rawRequest(
	redirectUri: string,
	path: string,
	options: { method?: string; host?: string } = {},
): Promise<RawResponse> {
	const url = new URL(redirectUri);
	return new Promise((resolve, reject) => {
		const req = request(
			{
				host: url.hostname.replaceAll(/^\[|\]$/g, ""),
				port: url.port,
				method: options.method ?? "GET",
				path,
				headers: { host: options.host ?? url.host },
				agent: false,
			},
			(response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk: string) => {
					body += chunk;
				});
				response.on("end", () =>
					resolve({ status: response.statusCode ?? 0, headers: response.headers, body }),
				);
			},
		);
		req.on("error", reject);
		req.end();
	});
}

/** The redirect URI's path plus `query`. */
export function callbackPath(redirectUri: string, query: Record<string, string>): string {
	return `${new URL(redirectUri).pathname}?${new URLSearchParams(query).toString()}`;
}

/** Whether a TCP connect to the listener of `redirectUri` is refused. */
export async function isClosed(redirectUri: string): Promise<boolean> {
	for (let attempt = 0; attempt < 50; attempt += 1) {
		try {
			await rawRequest(redirectUri, "/");
		} catch (error) {
			if (isErrnoException(error) && error.code === "ECONNREFUSED") {
				return true;
			}
		}
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
	}
	return false;
}

/** The reason of the {@link OAuthConfigError} `promise` rejects with. */
export async function configReason(promise: Promise<unknown>): Promise<string> {
	const error = await rejection(promise);
	expect(error).toBeInstanceOf(OAuthConfigError);
	if (!(error instanceof OAuthConfigError)) {
		throw error;
	}
	return error.reason;
}

// detectLoginMode() reads the environment and the standard streams; tests set both.
const streams = [process.stdin, process.stdout, process.stderr];
const ttyDescriptors = streams.map((stream) => Object.getOwnPropertyDescriptor(stream, "isTTY"));

/** Makes the process look like a desktop terminal (`tty`), or not, and on CI or not. */
export function terminal(options: { tty: boolean; ci?: boolean }): void {
	vi.stubEnv("CI", options.ci ? "true" : undefined);
	vi.stubEnv("DISPLAY", ":0");
	for (const name of ["SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"]) {
		vi.stubEnv(name, undefined);
	}
	for (const stream of streams) {
		Object.defineProperty(stream, "isTTY", {
			value: options.tty,
			configurable: true,
			writable: true,
		});
	}
}

/** Undoes {@link terminal}. */
export function restoreTerminal(): void {
	vi.unstubAllEnvs();
	streams.forEach((stream, index) => {
		const descriptor = ttyDescriptors[index];
		if (descriptor) {
			Object.defineProperty(stream, "isTTY", descriptor);
		} else {
			delete (stream as { isTTY?: boolean }).isTTY;
		}
	});
}

export interface TempApp {
	app: string;
	root: string;
	/** Where `credentials.json` goes. */
	dir: string;
}

/**
 * A fresh app whose state directory is under a new temporary directory: the state variable
 * is stubbed, so restore it with `vi.unstubAllEnvs()`.
 */
export function tempApp(): TempApp {
	counter += 1;
	const root = mkdtempSync(join(tmpdir(), "crust-auth-"));
	const app = `app-${counter}`;
	if (process.platform === "win32") {
		vi.stubEnv("LOCALAPPDATA", root);
		return { app, root, dir: join(root, app, "State") };
	}
	vi.stubEnv("XDG_STATE_HOME", root);
	return { app, root, dir: join(root, app) };
}

/** A token response for the scripted server. */
export const tokenResponse = (
	accessToken: string,
	refreshToken?: string,
	expiresIn = 3600,
): Response => {
	const body: JsonObject = {
		access_token: accessToken,
		token_type: "Bearer",
		expires_in: expiresIn,
	};
	if (refreshToken !== undefined) {
		body.refresh_token = refreshToken;
	}
	return json(body);
};

/** A token set as a login returns it, expired unless `expiresAt` says otherwise. */
export function loginTokens(fields: Partial<TokenSet> = {}): TokenSet {
	return {
		accessToken: "AT1",
		refreshToken: "RT1",
		tokenType: "Bearer",
		expiresAt: Date.now() - 1,
		scope: undefined,
		...fields,
	};
}

/** `credentials.json` as stored, typed where the tests read into it. */
export interface CredentialsFile extends JsonObject {
	storeId: string;
	encryption: { kind: string; keyId?: string; keyring?: string };
	/** Raw records by credential key. */
	records: JsonObject;
}

const isOptionalString = (value: JsonValue | undefined) =>
	value === undefined || typeof value === "string";

function isCredentialsFile(value: JsonValue): value is CredentialsFile {
	if (!isJsonObject(value) || !isJsonObject(value.encryption)) {
		return false;
	}
	const { kind, keyId, keyring } = value.encryption;
	return (
		typeof value.storeId === "string" &&
		typeof kind === "string" &&
		isOptionalString(keyId) &&
		isOptionalString(keyring) &&
		isJsonObject(value.records)
	);
}

/** `credentials.json` at `file`, parsed; throws when it is not a credentials document. */
export function readCredentialsFile(file: string): CredentialsFile {
	const text = readFileSync(file, "utf8");
	const parsed = parseJsonText(text);
	if (!isCredentialsFile(parsed)) {
		throw new Error(`${file} is not a credentials document: ${text}`);
	}
	return parsed;
}

/** The raw record of `key` in a document the store read; throws when there is none. */
export function rawRecord(document: CredentialsDocument | undefined, key: string): JsonObject {
	const raw = defined(document, "a credentials document").records[key];
	if (!isJsonObject(raw)) {
		throw new Error(`Expected a record of ${key}`);
	}
	return raw;
}

export interface TokenWorld extends TempApp {
	issuer: string;
	config: AuthConfig;
	store: CredentialStore;
	identity: CredentialIdentity;
	fetch: Fetch;
	requests: Array<RecordedRequest>;
	/** A token source of `identity` over `store` and the scripted server. */
	source(overrides?: Partial<TokenSourceOptions>): TokenSource;
	tokenRequests(): Array<RecordedRequest>;
	/** `credentials.json`. */
	file: string;
	/** `credentials.json`, parsed. */
	document(): CredentialsFile;
	/** The record of `key` in `credentials.json`; throws when the file has none. */
	record(key: string): JsonObject;
	/** The stored tokens of the record of `key`; throws when it holds none, as a tombstone does. */
	secret(key: string): JsonObject;
}

/**
 * A credentials file in a temporary state directory, a scripted server (`token` answers the
 * token endpoint) and a token source for `https://api.example.com`.
 */
export function tokenWorld(
	options: {
		token?: Handler;
		routes?: Record<string, Handler>;
		metadata?: Metadata;
		identity?: Partial<CredentialIdentity>;
		lockTimeoutMs?: number;
		keyring?: CredentialStoreOptions["keyring"];
	} = {},
): TokenWorld {
	const temp = tempApp();
	const issuer = uniqueIssuer();
	const fake = fakeFetch({
		[wellKnown(issuer)]: () => json(metadataFor(issuer, options.metadata)),
		[`${issuer}/token`]: options.token ?? (() => tokenResponse("AT2", "RT2")),
		...options.routes,
	});
	const config = defineServers({ servers: [{ issuer, clientId: "cli" }] });
	const store = credentialStore({
		app: temp.app,
		lockTimeoutMs: options.lockTimeoutMs ?? 5000,
		keyring: options.keyring,
	});
	const identity: CredentialIdentity = {
		issuer,
		clientId: "cli",
		apiOrigins: ["https://api.example.com"],
		...options.identity,
	};
	const source = (overrides: Partial<TokenSourceOptions> = {}) =>
		createTokenSource({ config, identity, store, fetch: fake.fetch, ...overrides });
	const tokenRequests = () =>
		fake.requests.filter((recorded) => recorded.url === `${issuer}/token`);
	const file = join(temp.dir, "credentials.json");
	const document = () => readCredentialsFile(file);
	const record = (key: string) => {
		const stored = document().records[key];
		if (!isJsonObject(stored)) {
			throw new Error(`Expected a record of ${key} in ${file}`);
		}
		return stored;
	};
	const secret = (key: string) => {
		const stored = record(key).secret;
		if (!isJsonObject(stored)) {
			throw new Error(`Expected the record of ${key} to hold a secret`);
		}
		return stored;
	};
	return {
		...temp,
		...fake,
		issuer,
		config,
		store,
		identity,
		source,
		tokenRequests,
		file,
		document,
		record,
		secret,
	};
}

/** Commits a login of `tokens` through `source`. */
export async function login(
	source: TokenSource,
	tokens: Partial<TokenSet> = {},
): Promise<Credential> {
	const ticket = await source.beginLogin();
	return ticket.commit(loginTokens(tokens));
}

/** The file key as a keyring entry stores it. */
export interface KeyringEntry {
	keyId: string;
	key: string;
}

/** The value of a keyring entry, parsed; throws when it holds no key. */
export function keyringEntry(value: string): KeyringEntry {
	const entry = parseJsonText(value);
	if (!isJsonObject(entry) || typeof entry.keyId !== "string" || typeof entry.key !== "string") {
		throw new Error("The keyring entry holds no file key");
	}
	return { keyId: entry.keyId, key: entry.key };
}

export interface FakeKeyring {
	backend: KeyringBackend;
	/** Stored values by `<service>\0<name>`. */
	entries: Map<string, string>;
	calls: Array<{ op: "get" | "set"; service: string; name: string }>;
	state: {
		get: "value" | "error" | "hang";
		readGate: Promise<void> | undefined;
		writeGate: Promise<void> | undefined;
	};
	writes(): number;
	/** The stored entry of `app`, parsed; throws when there is none. */
	entry(app: string): KeyringEntry;
}

/**
 * An in-memory OS keyring, installed as the backend every credential store of the test loads.
 * `get` is how the next reads answer: the stored value, an error, or never (past the deadline).
 * A read waits for `readGate`, and a write for `writeGate`, when one is set.
 */
export function fakeKeyring(kind: KeyringKind = "bun-secrets"): FakeKeyring {
	const entries = new Map<string, string>();
	const calls: Array<{ op: "get" | "set"; service: string; name: string }> = [];
	const state: FakeKeyring["state"] = {
		get: "value",
		readGate: undefined,
		writeGate: undefined,
	};
	const backend: KeyringBackend = {
		kind,
		async get(service, name) {
			calls.push({ op: "get", service, name });
			await state.readGate;
			if (state.get === "error") {
				throw new Error("The keyring is locked");
			}
			if (state.get === "hang") {
				return new Promise<never>(() => {});
			}
			return entries.get(`${service}\0${name}`);
		},
		async set(service, name, value) {
			calls.push({ op: "set", service, name });
			await state.writeGate;
			entries.set(`${service}\0${name}`, value);
		},
	};
	vi.spyOn(keyrings, "load").mockResolvedValue(backend);
	return {
		backend,
		entries,
		calls,
		state,
		writes: () => calls.filter((call) => call.op === "set").length,
		entry: (app) =>
			keyringEntry(defined(entries.get(`${app}\0credentials-key`), `a keyring entry of ${app}`)),
	};
}

/** No OS keyring: every credential store of the test falls back to the plaintext file. */
export function noKeyring(): void {
	vi.spyOn(keyrings, "load").mockResolvedValue(undefined);
}

/** Takes a lock with `take` and holds it until `release()`; resolves once it is held. */
export async function holdLock(
	take: (fn: () => Promise<void>) => Promise<void>,
): Promise<{ release(): Promise<void> }> {
	const acquired = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	const done = take(() => {
		acquired.resolve();
		return released.promise;
	});
	await Promise.race([acquired.promise, done]);
	return {
		async release() {
			released.resolve();
			await done;
		},
	};
}

/** An `onCode` that switches to fake timers first, so the device poll's waits can be skipped. */
export function fakeTimersFrom(
	onCode: (prompt: DeviceLoginPrompt) => void | Promise<void> = () => {},
): (prompt: DeviceLoginPrompt) => void | Promise<void> {
	return (prompt) => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		return onCode(prompt);
	};
}

/**
 * Settles a device login: once {@link fakeTimersFrom} switched timers, a second of fake time
 * per event loop turn; the login file's I/O runs on real time meanwhile.
 */
export async function settle<T>(promise: Promise<T>): Promise<T | Error> {
	const state = { done: false };
	const result = promise.catch((error: unknown) => {
		if (error instanceof Error) {
			return error;
		}
		throw error;
	});
	void result.finally(() => {
		state.done = true;
	});
	const deadline = Date.now() + 4000;
	while (!state.done && Date.now() < deadline) {
		if (vi.isFakeTimers()) {
			await vi.advanceTimersByTimeAsync(1000);
		}
		await new Promise((resolve) => {
			setImmediate(resolve);
		});
	}
	return result;
}
