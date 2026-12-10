/**
 * @module-tag windows
 * @module-tag macos
 */
import { once } from "node:events";
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { CrustStoreError } from "@crustjs/store";
import { isErrnoException } from "@crustjs/utils/error";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	callbackPath,
	configReason,
	fakeFetch,
	fakeKeyring,
	fakeTimersFrom,
	holdLock,
	login as storeLogin,
	isClosed,
	json,
	metadataFor,
	noKeyring,
	defined,
	portOf,
	rawRequest,
	readCredentialsFile,
	rejection,
	restoreTerminal,
	settle,
	tempApp,
	terminal,
	uniqueIssuer,
	wellKnown,
} from "../tests/helpers.ts";
import type { Metadata, RawResponse } from "../tests/helpers.ts";
import { defineServers } from "./config.ts";
import { credentialStore, credentialStoreInternals } from "./credentials.ts";
import { deviceCodeMessage } from "./display.ts";
import {
	AbortError,
	CredentialKeyError,
	CredentialMismatchError,
	CredentialStoreCorruptError,
	LoginRequiredError,
	LoginRequiresInteractionError,
	OAuthConfigError,
	StaleCommitError,
	UnsafeStorageError,
} from "./errors.ts";
// The client surface comes from the package root, as a consumer imports it.
import { createAuth } from "./index.ts";
import type {
	AuthToken,
	AuthWarning,
	BrowserLoginPrompt,
	DeviceLoginPrompt,
	LoginOptions,
	ProfileLoginOptions,
} from "./index.ts";
import { createTokenSource, refreshFlights } from "./token-source.ts";

const openBrowser = vi.hoisted(() => vi.fn(async (_url: string) => true));
vi.mock("./browser.ts", () => ({ openBrowser }));

/**
 * Every file `node:fs/promises` opens for reading from now until the spies are restored, so a
 * test can count the credentials file's reads. The store opens its file with numeric flags.
 */
function recordFileReads(): Array<string> {
	const fs = process.getBuiltinModule("node:fs/promises");
	const { open } = fs;
	const { O_RDWR, O_WRONLY } = fs.constants;
	const reads: Array<string> = [];
	vi.spyOn(fs, "open").mockImplementation((path, flags, ...rest) => {
		const reading =
			typeof flags === "number"
				? (flags & (O_WRONLY | O_RDWR)) === 0
				: flags === undefined || !/[wa+]/u.test(flags);
		if (reading) {
			reads.push(String(path));
		}
		return open(path, flags, ...rest);
	});
	return reads;
}

/** `token` refreshed by its own `refresh`, called as a method of the token. */
function refreshed(token: AuthToken): Promise<AuthToken> {
	if (token.refresh === undefined) {
		throw new Error("Expected a refresh function");
	}
	return token.refresh({});
}

const DEVICE = {
	device_code: "SENTINEL_DEVICE",
	user_code: "WDJB-MJHT",
	verification_uri: "https://login.example/device",
	verification_uri_complete: "https://login.example/device?user_code=WDJB-MJHT",
	expires_in: 600,
	interval: 5,
};
const TOKEN = {
	access_token: "AT",
	refresh_token: "RT",
	token_type: "Bearer",
	expires_in: 3600,
	scope: "read",
};
const API = "https://api.example.com";
const roots: Array<string> = [];

const writes: Array<string> = [];

/** `status().storage` without a keyring and without a stored login. */
const noLogins = { kind: "file", plaintextRecords: 0 } as const;

beforeEach(() => {
	// No test reaches the OS keyring; the keyring tests install a fake.
	noKeyring();
	terminal({ tty: true });
	openBrowser.mockClear();
	writes.length = 0;
	for (const stream of [process.stdout, process.stderr]) {
		const write = stream.write.bind(stream);
		vi.spyOn(stream, "write").mockImplementation((...args) => {
			writes.push(String(args[0]));
			return write(...args);
		});
	}
});

afterEach(() => {
	restoreTerminal();
	vi.restoreAllMocks();
	vi.useRealTimers();
	for (const root of roots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

type Route = Parameters<typeof fakeFetch>[0][string];

/**
 * A fresh authorization server behind a fake fetch, a fresh state directory, and a client for
 * both. `routes` and `metadata` replace the defaults.
 */
function setup(
	routes: (issuer: string) => Record<string, Route> = () => ({}),
	options: {
		name?: string;
		scope?: string;
		ports?: Array<number>;
		resource?: string | Array<string>;
		env?: string;
		metadata?: Metadata;
		strict?: boolean;
	} = {},
) {
	const temp = tempApp();
	roots.push(temp.root);
	const issuer = uniqueIssuer();
	const { metadata, ...rest } = options;
	const fake = fakeFetch({
		[wellKnown(issuer)]: () => json(metadataFor(issuer, metadata)),
		[`${issuer}/token`]: () => json(TOKEN),
		[`${issuer}/device`]: () => json(DEVICE),
		[`${issuer}/revoke`]: () => new Response(null, { status: 200 }),
		...routes(issuer),
	});
	const auth = createAuth({
		app: temp.app,
		issuer,
		clientId: "cli",
		apiOrigins: [API],
		scope: "read",
		fetch: fake.fetch,
		...rest,
	});
	const tokenRequests = () => fake.requests.filter(({ url }) => url === `${issuer}/token`);
	return { issuer, auth, ...temp, ...fake, tokenRequests };
}

/** What {@link browser} was shown, and the callback page it then asked for. */
interface Seen {
	prompt?: BrowserLoginPrompt;
	page?: Promise<RawResponse>;
}

/** An `onUrl` that plays the browser: it sends the callback for the URL it is given. */
function browser() {
	const seen: Seen = {};
	const onUrl = (prompt: BrowserLoginPrompt) => {
		seen.prompt = prompt;
		const url = new URL(prompt.url);
		const redirectUri = defined(url.searchParams.get("redirect_uri"), "a redirect_uri parameter");
		// Not awaited: the page is answered once login() waits for the callback.
		seen.page = rawRequest(
			redirectUri,
			callbackPath(redirectUri, {
				code: "CODE",
				state: defined(url.searchParams.get("state"), "a state parameter"),
			}),
		);
		// A login that fails before the exchange drops this connection.
		seen.page.catch(() => {});
	};
	/** The prompt `onUrl` was given; throws before the login showed one. */
	const prompt = () => defined(seen.prompt, "a browser prompt");
	return {
		onUrl,
		prompt,
		/** The callback page `onUrl` asked for. */
		page: () => defined(seen.page, "a callback page request"),
		redirectUri: () =>
			defined(new URL(prompt().url).searchParams.get("redirect_uri"), "a redirect_uri parameter"),
	};
}

/** A loopback port free right now. */
async function freePort(): Promise<number> {
	const server = createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const port = portOf(server);
	server.close();
	await once(server, "close");
	return port;
}

/** A response that never comes; the request aborts `controller` when it arrives. */
function hang(controller: AbortController): Promise<Response> {
	controller.abort();
	return new Promise(() => {});
}

const noCode = () => {
	throw new Error("unexpected device login");
};
const noUrl = () => {
	throw new Error("unexpected browser login");
};

describe("createAuth", () => {
	it("validates its options with the building blocks' rules and does no I/O", async () => {
		const fetch = vi.fn();
		const base = {
			app: "acme",
			issuer: "https://as.example",
			clientId: "cli",
			apiOrigins: [API],
			fetch,
		};
		const auth = createAuth(base);
		expect(Object.isFrozen(auth)).toBe(true);
		expect(fetch).not.toHaveBeenCalled();
		const reason = (options: JsonObject) =>
			configReason(Promise.resolve().then(() => createAuth({ ...base, ...options })));
		expect(await reason({ app: "" })).toBe("invalid-option");
		expect(await reason({ app: "  " })).toBe("invalid-option");
		expect(await reason({ app: "a/b" })).toBe("invalid-option");
		expect(await reason({ app: String.raw`a\b` })).toBe("invalid-option");
		expect(await reason({ app: "." })).toBe("invalid-option");
		expect(await reason({ app: ".." })).toBe("invalid-option");
		expect(await reason({ name: "" })).toBe("invalid-option");
		expect(await reason({ issuer: "http://as.example" })).toBe("invalid-url");
		expect(await reason({ clientId: "" })).toBe("invalid-option");
		expect(await reason({ clientSecret: "" })).toBe("invalid-option");
		expect(await reason({ redirectPath: "/a/../b" })).toBe("invalid-option");
		expect(await reason({ scope: " " })).toBe("invalid-option");
		expect(await reason({ resource: "api" })).toBe("invalid-option");
		expect(await reason({ resource: ["https://api.example.com/#v1"] })).toBe("invalid-option");
		expect(await reason({ resource: [42] })).toBe("invalid-option");
		expect(await reason({ ports: [70_000] })).toBe("invalid-option");
		expect(await reason({ hosts: ["localhost"] })).toBe("invalid-option");
		expect(await reason({ apiOrigins: [] })).toBe("invalid-option");
		expect(await reason({ apiOrigins: ["http://api.example.com"] })).toBe("invalid-url");
		expect(await reason({ env: " " })).toBe("invalid-option");
		expect(() =>
			createAuth({
				...base,
				issuer: "http://127.0.0.1:9000",
				allowInsecureLoopback: true,
				apiOrigins: ["http://127.0.0.1:9000"],
			}),
		).not.toThrow();
	});
});

it.skipIf(process.platform === "win32")(
	"the first use of the login file throws the store's PATH error when the state directory has no absolute base",
	async () => {
		vi.stubEnv("XDG_STATE_HOME", "relative/state");
		vi.stubEnv("HOME", "relative-home");
		const auth = createAuth({
			app: "acme",
			issuer: "https://as.example",
			clientId: "cli",
			apiOrigins: [API],
		});
		const error = await rejection(auth.status());
		expect(error).toBeInstanceOf(CrustStoreError);
		expect(error instanceof CrustStoreError && error.is("PATH")).toBe(true);
	},
);

describe("login() in a browser", () => {
	it("signs in end to end with a detached login and closes the listener", async () => {
		const ports = [0];
		const { auth, requests } = setup(undefined, { ports });
		// The listener uses the ports it was created with, not a later change to the caller's array.
		ports[0] = -1;
		const { login } = auth;
		const play = browser();
		expect(await login({ onUrl: play.onUrl, onCode: noCode })).toBeUndefined();
		expect(await auth.token()).toMatchObject({ value: "AT", source: "login" });
		expect((await play.page()).status).toBe(200);
		const url = new URL(play.prompt().url);
		expect(url.searchParams.get("scope")).toBe("read");
		const exchange = requests.filter((request) => request.body.get("grant_type"));
		expect(exchange).toHaveLength(1);
		expect(defined(exchange[0], "a code exchange").body.get("code")).toBe("CODE");
		expect(await isClosed(play.redirectUri())).toBe(true);
	});

	it("writes nothing to stdout or stderr and opens no browser by itself", async () => {
		const { auth } = setup();
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		expect(writes).toEqual([]);
		expect(openBrowser).not.toHaveBeenCalled();
	});

	it("open() opens exactly the session URL", async () => {
		const { auth } = setup();
		const play = browser();
		await auth.login({
			onUrl: async (prompt) => {
				await prompt.open();
				play.onUrl(prompt);
			},
			onCode: noCode,
		});
		expect(openBrowser).toHaveBeenCalledTimes(1);
		expect(defined(openBrowser.mock.calls[0], "a call to openBrowser")[0]).toBe(play.prompt().url);
	});

	it("open() reports whether a browser was launched", async () => {
		const { auth } = setup();
		const play = browser();
		const opened: Array<boolean> = [];
		openBrowser.mockResolvedValueOnce(false);
		await auth.login({
			onUrl: async (prompt) => {
				opened.push(await prompt.open());
				play.onUrl(prompt);
			},
			onCode: noCode,
		});
		expect(opened).toEqual([false]);
	});

	it("sends resource in the authorization URL and the code exchange", async () => {
		const resource = ["https://api.example.com", "urn:example:api"];
		const { auth, requests } = setup(undefined, { resource });
		const play = browser();
		await auth.login({ onUrl: play.onUrl, onCode: noCode });
		expect(new URL(play.prompt().url).searchParams.getAll("resource")).toEqual(resource);
		const exchange = requests.filter((request) => request.body.get("grant_type"));
		expect(exchange.map((request) => request.body.getAll("resource"))).toEqual([resource]);
	});

	it("passes the scope override, the fixed port and the result page", async () => {
		const port = await freePort();
		const { auth } = setup(undefined, { scope: "read", ports: [port] });
		const play = browser();
		await auth.login({
			scope: "write",
			onUrl: play.onUrl,
			onCode: noCode,
			page: ({ outcome }) => `<p>${outcome} at Acme</p>`,
		});
		expect(new URL(play.prompt().url).searchParams.get("scope")).toBe("write");
		expect(new URL(play.redirectUri()).port).toBe(String(port));
		expect((await play.page()).body).toBe("<p>success at Acme</p>");
	});

	it("fails with the error of a throwing onUrl and leaves no listener", async () => {
		const { auth, requests } = setup();
		let redirectUri = "";
		const thrown = new Error("onUrl failed");
		const error = await rejection(
			auth.login({
				onUrl: async ({ url }) => {
					redirectUri = defined(
						new URL(url).searchParams.get("redirect_uri"),
						"a redirect_uri parameter",
					);
					throw thrown;
				},
				onCode: noCode,
			}),
		);
		expect(error).toBe(thrown);
		expect(await isClosed(redirectUri)).toBe(true);
		expect(requests.some((request) => request.body.get("grant_type"))).toBe(false);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("aborts while onUrl is pending: rejects at once, closes the listener, ignores the late result", async () => {
		const { auth } = setup();
		const controller = new AbortController();
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		let redirectUri = "";
		let fail!: (error: Error) => void;
		const login = auth.login({
			signal: controller.signal,
			onUrl: ({ url }) => {
				redirectUri = defined(
					new URL(url).searchParams.get("redirect_uri"),
					"a redirect_uri parameter",
				);
				queueMicrotask(() => controller.abort());
				// A prompt the user never answers.
				return new Promise<void>((_resolve, reject) => {
					fail = reject;
				});
			},
			onCode: noCode,
		});
		expect(await rejection(login)).toBeInstanceOf(AbortError);
		expect(await isClosed(redirectUri)).toBe(true);
		fail(new Error("the prompt failed late"));
		await new Promise((resolve) => {
			setImmediate(resolve);
		});
		process.off("unhandledRejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
	});

	it.each(["onUrl", "onCode"] as const)(
		"%s that aborts the login itself and rejects later leaves no unhandled rejection",
		async (callback) => {
			const { auth } = setup();
			const controller = new AbortController();
			const unhandled = vi.fn();
			process.on("unhandledRejection", unhandled);
			let fail!: (error: Error) => void;
			const prompt = () => {
				controller.abort();
				return new Promise<void>((_resolve, reject) => {
					fail = reject;
				});
			};
			const login = auth.login({
				flow: callback === "onCode" ? "device" : "auto",
				signal: controller.signal,
				onUrl: callback === "onUrl" ? prompt : browser().onUrl,
				onCode: callback === "onCode" ? prompt : noCode,
			});
			expect(await rejection(login)).toBeInstanceOf(AbortError);
			fail(new Error("the prompt failed late"));
			await new Promise((resolve) => {
				setImmediate(resolve);
			});
			process.off("unhandledRejection", unhandled);
			expect(unhandled).not.toHaveBeenCalled();
		},
	);

	it("a second login after a failed one succeeds", async () => {
		const { auth } = setup();
		const thrown = new Error("onUrl failed");
		expect(
			await rejection(
				auth.login({
					onUrl: () => {
						throw thrown;
					},
					onCode: noCode,
				}),
			),
		).toBe(thrown);
		expect(await auth.login({ onUrl: browser().onUrl, onCode: noCode })).toBeUndefined();
		expect(await auth.token()).toMatchObject({ value: "AT", source: "login" });
	});

	it("aborts while waiting for the browser and leaves no listener", async () => {
		const { auth } = setup();
		const controller = new AbortController();
		let redirectUri = "";
		const login = auth.login({
			signal: controller.signal,
			onUrl: ({ url }) => {
				redirectUri = defined(
					new URL(url).searchParams.get("redirect_uri"),
					"a redirect_uri parameter",
				);
				setTimeout(() => controller.abort(), 20);
			},
			onCode: noCode,
		});
		expect(await rejection(login)).toBeInstanceOf(AbortError);
		expect(await isClosed(redirectUri)).toBe(true);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("aborts during the code exchange and leaves no listener", async () => {
		const controller = new AbortController();
		const { auth } = setup((issuer) => ({ [`${issuer}/token`]: () => hang(controller) }));
		const play = browser();
		const error = await rejection(
			auth.login({ signal: controller.signal, onUrl: play.onUrl, onCode: noCode }),
		);
		expect(error).toBeInstanceOf(AbortError);
		expect(await isClosed(play.redirectUri())).toBe(true);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("aborts during discovery before any listener", async () => {
		const controller = new AbortController();
		const { auth } = setup((issuer) => ({ [wellKnown(issuer)]: () => hang(controller) }));
		const onUrl = vi.fn();
		const error = await rejection(auth.login({ signal: controller.signal, onUrl, onCode: noCode }));
		expect(error).toBeInstanceOf(AbortError);
		expect(onUrl).not.toHaveBeenCalled();
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});
});

describe("login() with a device code", () => {
	it("shows the code through onCode, never the device code, and writes nothing", async () => {
		const { auth } = setup(undefined, { name: "Acme" });
		const prompts: Array<DeviceLoginPrompt> = [];
		await settle(
			auth.login({
				flow: "device",
				onUrl: noUrl,
				onCode: fakeTimersFrom((prompt) => void prompts.push(prompt)),
			}),
		);
		expect(await auth.token()).toMatchObject({ value: "AT", source: "login" });
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toEqual({
			userCode: DEVICE.user_code,
			verificationUri: DEVICE.verification_uri,
			verificationUriComplete: DEVICE.verification_uri_complete,
			expiresAt: expect.any(Number),
			message: deviceCodeMessage({
				app: "Acme",
				userCode: DEVICE.user_code,
				verificationUri: DEVICE.verification_uri,
			}),
		});
		expect(JSON.stringify(prompts)).not.toContain(DEVICE.device_code);
		expect(writes).toEqual([]);
	});

	it("names the app in the message by default", async () => {
		const { auth, app } = setup();
		let message = "";
		await settle(
			auth.login({
				flow: "device",
				onUrl: noUrl,
				onCode: fakeTimersFrom((prompt) => void (message = prompt.message)),
			}),
		);
		expect(message).toContain(`To sign in to ${app}, open:`);
	});

	it("sends resource in the device authorization request and every poll", async () => {
		const { auth, issuer, requests } = setup(undefined, { resource: "https://api.example.com" });
		await settle(auth.login({ flow: "device", onUrl: noUrl, onCode: fakeTimersFrom(() => {}) }));
		const sent = requests.filter(
			({ url }) => url === `${issuer}/device` || url === `${issuer}/token`,
		);
		expect(sent.map(({ url }) => url)).toEqual([`${issuer}/device`, `${issuer}/token`]);
		for (const request of sent) {
			expect(request.body.getAll("resource")).toEqual(["https://api.example.com"]);
		}
	});

	it("uses the device login where no browser can open", async () => {
		vi.stubEnv("SSH_CONNECTION", "1 2 3 4");
		const { auth } = setup();
		const onCode = vi.fn();
		await settle(auth.login({ onUrl: noUrl, onCode: fakeTimersFrom(onCode) }));
		expect(onCode).toHaveBeenCalledTimes(1);
	});

	it("aborts while onCode is pending: rejects at once and never polls", async () => {
		const { auth, requests, issuer } = setup();
		const controller = new AbortController();
		const login = auth.login({
			flow: "device",
			signal: controller.signal,
			onUrl: noUrl,
			onCode: () => {
				queueMicrotask(() => controller.abort());
				return new Promise<void>(() => {});
			},
		});
		expect(await rejection(login)).toBeInstanceOf(AbortError);
		expect(requests.some((request) => request.url === `${issuer}/token`)).toBe(false);
	});

	it("fails with the error of a rejecting onCode and never polls", async () => {
		const { auth, requests, issuer } = setup();
		const thrown = new Error("onCode failed");
		const error = await settle(
			auth.login({
				flow: "device",
				onUrl: noUrl,
				onCode: async () => {
					throw thrown;
				},
			}),
		);
		expect(error).toBe(thrown);
		expect(requests.some((request) => request.url === `${issuer}/token`)).toBe(false);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("aborts while starting and while polling", async () => {
		const starting = new AbortController();
		const first = setup((issuer) => ({ [`${issuer}/device`]: () => hang(starting) }));
		const onCode = vi.fn();
		const login = first.auth.login({
			flow: "device",
			signal: starting.signal,
			onUrl: noUrl,
			onCode,
		});
		expect(await settle(login)).toBeInstanceOf(AbortError);
		expect(onCode).not.toHaveBeenCalled();
		expect(await first.auth.status()).toEqual({ source: "none", storage: noLogins });

		const polling = new AbortController();
		const second = setup();
		const waiting = second.auth.login({
			flow: "device",
			signal: polling.signal,
			onUrl: noUrl,
			onCode: fakeTimersFrom(() => void setTimeout(() => polling.abort(), 1000)),
		});
		expect(await settle(waiting)).toBeInstanceOf(AbortError);
		expect(second.requests.some((request) => request.body.get("grant_type"))).toBe(false);
		expect(await second.auth.status()).toEqual({ source: "none", storage: noLogins });
	});
});

describe("login() without a person at a terminal", () => {
	it.each([
		["on CI", { tty: true, ci: true }],
		["without a terminal", { tty: false }],
	])("refuses %s before any request", async (_name, state) => {
		terminal(state);
		const { auth, requests } = setup();
		const options: LoginOptions = { onUrl: noUrl, onCode: noCode };
		const error = await rejection(auth.login(options));
		expect(error).toBeInstanceOf(LoginRequiresInteractionError);
		expect(error).toMatchObject({ code: "login-requires-interaction" });
		expect(error.message).toContain("device login");
		expect(error.message).not.toContain("ACME_TOKEN");
		expect(requests).toEqual([]);
	});

	it("names the token variable when env is configured", async () => {
		terminal({ tty: false });
		const { auth } = setup(undefined, { env: "ACME_TOKEN" });
		const error = await rejection(auth.login({ onUrl: noUrl, onCode: noCode }));
		expect(error.message).toContain("or set ACME_TOKEN to a token");
	});

	it("runs the device login when asked to, even on CI", async () => {
		terminal({ tty: false, ci: true });
		const { auth } = setup();
		const onCode = vi.fn();
		expect(
			await settle(auth.login({ flow: "device", onUrl: noUrl, onCode: fakeTimersFrom(onCode) })),
		).toBeUndefined();
		expect(onCode).toHaveBeenCalledTimes(1);
	});

	it.each([
		["over SSH", () => vi.stubEnv("SSH_CONNECTION", "1 2 3 4")],
		["on CI without a terminal", () => terminal({ tty: false, ci: true })],
	])("runs the browser login when asked to, %s", async (_name, arrange) => {
		arrange();
		const { auth } = setup();
		await auth.login({ flow: "browser", onUrl: browser().onUrl, onCode: noCode });
		expect((await auth.token()).value).toBe("AT");
	});
});

it("an OAuthConfigError from a building block reaches the caller", async () => {
	const { auth } = setup(undefined, { metadata: { authorization_endpoint: undefined } });
	const error = await rejection(auth.login({ onUrl: noUrl, onCode: noCode }));
	expect(error).toBeInstanceOf(OAuthConfigError);
	expect(error).toMatchObject({ reason: "unsupported" });
});

/** Signs in through the browser and returns the client's world. */
async function signedIn(...args: Parameters<typeof setup>) {
	const world = setup(...args);
	await world.auth.login({ onUrl: browser().onUrl, onCode: noCode });
	return world;
}

describe("the stored login", () => {
	it("token() returns it, refreshes it when it is about to expire, and checks the API origin", async () => {
		let issued = 0;
		const { auth, tokenRequests } = await signedIn((issuer) => ({
			[`${issuer}/token`]: () => {
				issued += 1;
				return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
			},
		}));
		const { token } = auth;
		const first = await token({ baseUrl: `${API}/v1` });
		expect(first).toMatchObject({ value: "AT2", source: "login" });
		expect(tokenRequests()).toHaveLength(2);
		expect(JSON.stringify(first)).not.toContain("AT2");
		expect((await refreshed(first)).value).toBe("AT3");
		expect(await rejection(token({ baseUrl: "https://evil.example" }))).toBeInstanceOf(
			CredentialMismatchError,
		);
	});

	it("records the login's resource, and a refresh sends it as a token source would", async () => {
		const resource = ["https://api.example.com", "urn:example:api"];
		let issued = 0;
		const { auth, dir, tokenRequests } = await signedIn(
			(issuer) => ({
				[`${issuer}/token`]: () => {
					issued += 1;
					return json({
						...TOKEN,
						access_token: `AT${issued}`,
						expires_in: issued === 1 ? 1 : 3600,
					});
				},
			}),
			{ resource },
		);
		const { records } = readCredentialsFile(join(dir, "credentials.json"));
		expect(
			Object.values(records).map((record) => (isJsonObject(record) ? record.resource : undefined)),
		).toEqual([resource]);
		expect(await auth.token()).toMatchObject({ value: "AT2" });
		expect(tokenRequests().map((request) => request.body.get("grant_type"))).toEqual([
			"authorization_code",
			"refresh_token",
		]);
		expect(defined(tokenRequests()[1], "a second token request").body.getAll("resource")).toEqual(
			resource,
		);
	});

	it("token() without baseUrl serves the user-info address on the issuer; with it, the origin check refuses", async () => {
		const { auth, issuer } = await signedIn();
		expect(await auth.token()).toMatchObject({ value: "AT", source: "login" });
		expect(await rejection(auth.token({ baseUrl: `${issuer}/userinfo` }))).toBeInstanceOf(
			CredentialMismatchError,
		);
		expect(await rejection(auth.token({ baseUrl: "" }))).toMatchObject({
			code: "oauth-config",
			reason: "invalid-url",
		});
	});

	it("token() without a login throws LoginRequiredError", async () => {
		const { auth } = setup();
		const error = await rejection(auth.token());
		expect(error).toBeInstanceOf(LoginRequiredError);
		expect(error).toMatchObject({ code: "login-required" });
	});

	it("an env token wins, and is never stored or refreshed", async () => {
		const { auth, dir, tokenRequests } = setup(undefined, { env: "ACME_TOKEN" });
		vi.stubEnv("ACME_TOKEN", "ENV_TOKEN");
		const envToken = await auth.token();
		expect(envToken).toEqual({ value: "ENV_TOKEN", source: "env" });
		expect(envToken.refresh).toBeUndefined();
		expect(await auth.status()).toEqual({ source: "env" });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		expect((await auth.token()).value).toBe("ENV_TOKEN");
		expect(readFileSync(join(dir, "credentials.json"), "utf8")).not.toContain("ENV_TOKEN");
		expect(tokenRequests()).toHaveLength(1);
		vi.stubEnv("ACME_TOKEN", "  ");
		expect(await auth.token()).toMatchObject({ value: "AT", source: "login" });
	});

	it.each(["corrupt", "unsafe"])(
		"status() with an env token reads neither the file nor the keyring, even when it is %s",
		async (state) => {
			const keyring = fakeKeyring();
			const { auth, dir } = await signedIn(undefined, { env: "ACME_TOKEN" });
			if (state === "corrupt") {
				writeFileSync(join(dir, "credentials.json"), "{ not json");
			} else if (process.platform !== "win32") {
				chmodSync(dir, 0o777);
			}
			vi.stubEnv("ACME_TOKEN", "ENV_TOKEN");
			const reads = keyring.calls.length;
			expect(await auth.status()).toEqual({ source: "env" });
			expect(keyring.calls.length).toBe(reads);
			expect((await auth.token()).value).toBe("ENV_TOKEN");
		},
	);

	it("an env token with baseUrl goes only to apiOrigins, read from neither the file nor the keyring", async () => {
		const keyring = fakeKeyring();
		const { auth, dir } = await signedIn(undefined, { env: "ACME_TOKEN" });
		writeFileSync(join(dir, "credentials.json"), "{ not json");
		vi.stubEnv("ACME_TOKEN", "ENV_TOKEN");
		const reads = keyring.calls.length;
		expect(await auth.token({ baseUrl: "HTTPS://API.example.com:443/v1" })).toEqual({
			value: "ENV_TOKEN",
			source: "env",
		});
		const error = await rejection(auth.token({ baseUrl: "https://evil.example/v1" }));
		expect(error).toBeInstanceOf(CredentialMismatchError);
		// Not stored, so not "log in again".
		expect(error).toMatchObject({
			reason: "origin",
			message: "The token in ACME_TOKEN is not for this API's origin",
		});
		expect(await rejection(auth.token({ baseUrl: "" }))).toMatchObject({
			code: "oauth-config",
			reason: "invalid-url",
		});
		expect(keyring.calls.length).toBe(reads);
	});

	it("an env token is trimmed and honors an aborted signal", async () => {
		const { auth } = setup(undefined, { env: "ACME_TOKEN" });
		vi.stubEnv("ACME_TOKEN", "  ENV_TOKEN\n");
		expect((await auth.token()).value).toBe("ENV_TOKEN");
		expect(await rejection(auth.token({ signal: AbortSignal.abort() }))).toBeInstanceOf(AbortError);
	});

	it("an abort while the commit waits for the file's lock stores nothing", async () => {
		const controller = new AbortController();
		const world = setup((issuer) => ({
			[`${issuer}/token`]: () => {
				// The commit is waiting for the held lock by the time this fires.
				setTimeout(() => controller.abort(), 50);
				return json(TOKEN);
			},
		}));
		const store = credentialStore({ app: world.app });
		const other = createTokenSource({
			config: defineServers({ servers: [{ issuer: world.issuer, clientId: "cli" }] }),
			identity: { issuer: world.issuer, clientId: "cli", apiOrigins: [API] },
			store,
		});
		const play = browser();
		let lock: { release(): Promise<void> } | undefined;
		const error = await rejection(
			world.auth.login({
				signal: controller.signal,
				onUrl: async (prompt) => {
					lock = await holdLock((fn) =>
						credentialStoreInternals(store).lockIdentity(other.key, fn),
					);
					play.onUrl(prompt);
				},
				onCode: noCode,
			}),
		);
		await defined(lock, "the held lock").release();
		expect(error).toBeInstanceOf(AbortError);
		expect(world.tokenRequests()).toHaveLength(1);
		expect(await world.auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("status() throws for a login stored for another issuer", async () => {
		const { auth, app } = setup();
		const otherIssuer = uniqueIssuer();
		await storeLogin(
			createTokenSource({
				config: defineServers({ servers: [{ issuer: otherIssuer, clientId: "cli" }] }),
				identity: { issuer: otherIssuer, clientId: "cli", apiOrigins: [API] },
				store: credentialStore({ app }),
			}),
		);
		const error = await rejection(auth.status());
		expect(error).toBeInstanceOf(CredentialMismatchError);
		expect(error).toMatchObject({ reason: "issuer" });
	});

	it("status() throws for a credentials file that is a symbolic link", async () => {
		const { auth, dir, root } = await signedIn();
		const file = join(dir, "credentials.json");
		const target = join(root, "target.json");
		writeFileSync(target, readFileSync(file));
		rmSync(file);
		try {
			symlinkSync(target, file, "file");
		} catch (error) {
			// Windows without the symlink privilege: nothing to refuse.
			if (isErrnoException(error) && error.code === "EPERM") {
				return;
			}
			throw error;
		}
		expect(await rejection(auth.status())).toBeInstanceOf(UnsafeStorageError);
	});

	// Another user who can write to the directory could have planted the file.
	it.skipIf(process.platform === "win32")(
		"status() and token() refuse a login in a directory others can write to",
		async () => {
			const { auth, dir } = await signedIn();
			chmodSync(dir, 0o777);
			expect(await rejection(auth.status())).toBeInstanceOf(UnsafeStorageError);
			expect(await rejection(auth.token())).toBeInstanceOf(UnsafeStorageError);
		},
	);

	it("status() reports the three sources without a request or waiting for a lock", async () => {
		const { auth, app, issuer, fetch, requests } = setup();
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		const before = requests.length;
		// Another process of the app holds the login's lock.
		const store = credentialStore({ app });
		const other = createTokenSource({
			config: defineServers({ servers: [{ issuer, clientId: "cli" }] }),
			identity: { issuer, clientId: "cli", apiOrigins: [API] },
			store,
			fetch,
		});
		const lock = await holdLock((fn) =>
			credentialStoreInternals(store).lockIdentity(other.key, fn),
		);
		expect(await auth.status()).toEqual({
			source: "login",
			expiresAt: expect.any(Number),
			scope: "read",
			storage: { kind: "file", plaintextRecords: 1 },
		});
		await lock.release();
		expect(requests).toHaveLength(before);
	});

	it("status() throws for a corrupt file", async () => {
		const { auth, dir } = await signedIn();
		writeFileSync(join(dir, "credentials.json"), "{ not json");
		expect(await rejection(auth.status())).toBeInstanceOf(CredentialStoreCorruptError);
	});

	it("logout() deletes the login and revokes it, detached", async () => {
		const { auth, requests, issuer } = await signedIn();
		const { logout } = auth;
		expect(await logout()).toEqual({ local: "deleted", remote: "revoked" });
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
		expect(requests.filter(({ url }) => url === `${issuer}/revoke`).length).toBeGreaterThan(0);
	});

	it("logout() of a login that never existed, or is already gone, reports absent", async () => {
		const { auth, requests, issuer } = setup();
		expect(await auth.logout()).toEqual({ local: "absent", remote: "skipped" });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		expect(await auth.logout()).toEqual({ local: "deleted", remote: "revoked" });
		expect(await auth.logout()).toEqual({ local: "absent", remote: "skipped" });
		expect(requests.filter(({ url }) => url === `${issuer}/revoke`)).toHaveLength(2);
	});

	it("a logout while a login runs is not undone, even when there was no login to delete", async () => {
		const { auth } = setup();
		const play = browser();
		let loggedOut: unknown;
		const error = await rejection(
			auth.login({
				onUrl: async (prompt) => {
					loggedOut = await auth.logout();
					play.onUrl(prompt);
				},
				onCode: noCode,
			}),
		);
		expect(loggedOut).toEqual({ local: "absent", remote: "skipped" });
		expect(error).toBeInstanceOf(StaleCommitError);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});
});

const flight = () => [...refreshFlights.values()][0];

describe("storage", () => {
	it("encrypts the login under a key in the OS keyring by default; status() reads the key, never writes it", async () => {
		const keyring = fakeKeyring("napi-keyring");
		const warnings: Array<AuthWarning> = [];
		const onWarning = (warning: AuthWarning) => warnings.push(warning);
		const { auth, app, dir } = setup();
		expect(await auth.status()).toEqual({
			source: "none",
			storage: { kind: "napi-keyring", plaintextRecords: 0 },
		});
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, onWarning });
		const text = readFileSync(join(dir, "credentials.json"), "utf8");
		expect(parseJsonText(text)).toHaveProperty("encryption", {
			kind: "aes-256-gcm",
			keyId: keyring.entry(app).keyId,
			keyring: "napi-keyring",
		});
		expect(text).not.toMatch(/"AT"|"RT"/);
		expect((await auth.token()).value).toBe("AT");
		const before = keyring.calls.length;
		expect((await auth.status()).storage).toEqual({ kind: "napi-keyring", plaintextRecords: 0 });
		expect(keyring.calls.length - before).toBeLessThanOrEqual(1);
		expect(keyring.writes()).toBe(1);
		expect(warnings).toEqual([]);
	});

	it("without a keyring, stores the login in plaintext and tells each login's onWarning, printing nothing", async () => {
		const { auth } = setup();
		const first: Array<AuthWarning> = [];
		const second: Array<AuthWarning> = [];
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, onWarning: (w) => first.push(w) });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, onWarning: (w) => second.push(w) });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		expect(first).toEqual([{ code: "plaintext-storage" }]);
		expect(second).toEqual([{ code: "plaintext-storage" }]);
		expect(writes).toEqual([]);
		expect((await auth.status()).storage).toEqual({ kind: "file", plaintextRecords: 1 });
	});

	it("without a keyring, tells the onWarning of the token() call whose refresh stored the login", async () => {
		let issued = 0;
		const { auth } = await signedIn((issuer) => ({
			[`${issuer}/token`]: () => {
				issued += 1;
				return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
			},
		}));
		const warnings: Array<AuthWarning> = [];
		const token = await auth.token({ onWarning: (warning) => warnings.push(warning) });
		expect(token.value).toBe("AT2");
		expect(warnings).toEqual([{ code: "plaintext-storage" }]);
		expect((await refreshed(token)).value).toBe("AT3");
		expect(warnings).toEqual([{ code: "plaintext-storage" }, { code: "plaintext-storage" }]);
		// A token that needs no refresh writes nothing, so nothing is reported.
		await auth.token({ onWarning: (warning) => warnings.push(warning) });
		expect(warnings).toHaveLength(2);
	});

	it("without a keyring, a shared refresh tells every call still waiting for it, not one that left", async () => {
		let issued = 0;
		const { auth, app, issuer, fetch } = await signedIn((serverIssuer) => ({
			[`${serverIssuer}/token`]: () => {
				issued += 1;
				return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
			},
		}));
		// The login's lock is held until all three calls wait for the same refresh.
		const store = credentialStore({ app });
		const { key } = createTokenSource({
			config: defineServers({ servers: [{ issuer, clientId: "cli" }] }),
			identity: { issuer, clientId: "cli", apiOrigins: [API] },
			store,
			fetch,
		});
		const lock = await holdLock((fn) => credentialStoreInternals(store).lockIdentity(key, fn));
		const joined: Array<AuthWarning> = [];
		const left: Array<AuthWarning> = [];
		const leaving = new AbortController();
		// The first call starts the refresh without a callback; the others join it.
		const starter = auth.token();
		await vi.waitFor(() => expect(flight()?.waiters).toBe(1));
		const joiner = auth.token({ onWarning: (warning) => joined.push(warning) });
		const quitter = auth.token({
			signal: leaving.signal,
			onWarning: (warning) => left.push(warning),
		});
		await vi.waitFor(() => expect(flight()?.waiters).toBe(3));
		leaving.abort();
		expect(await rejection(quitter)).toBeInstanceOf(AbortError);
		await lock.release();
		expect((await starter).value).toBe("AT2");
		expect((await joiner).value).toBe("AT2");
		expect(joined).toEqual([{ code: "plaintext-storage" }]);
		expect(left).toEqual([]);
	});

	it("without a keyring, a call that joins a shared refresh while its token request runs is told too", async () => {
		let issued = 0;
		let answer!: () => void;
		const answered = new Promise<void>((resolve) => {
			answer = resolve;
		});
		const { auth, tokenRequests } = await signedIn((issuer) => ({
			[`${issuer}/token`]: async () => {
				issued += 1;
				if (issued > 1) {
					await answered;
				}
				return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
			},
		}));
		const warnings: Array<AuthWarning> = [];
		// The first call starts the refresh without a callback; the second joins once its request is sent.
		const starter = auth.token();
		await vi.waitFor(() => expect(tokenRequests()).toHaveLength(2));
		const joiner = auth.token({ onWarning: (warning) => warnings.push(warning) });
		await vi.waitFor(() => expect(flight()?.waiters).toBe(2));
		answer();
		expect((await starter).value).toBe("AT2");
		expect((await joiner).value).toBe("AT2");
		expect(warnings).toEqual([{ code: "plaintext-storage" }]);
		expect(tokenRequests()).toHaveLength(2);
	});

	it("without a keyring, a throwing onWarning fails only its own call of a shared refresh", async () => {
		let issued = 0;
		const { auth, app, issuer, fetch, tokenRequests } = await signedIn((serverIssuer) => ({
			[`${serverIssuer}/token`]: () => {
				issued += 1;
				return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
			},
		}));
		// The login's lock is held until both calls wait for the same refresh.
		const store = credentialStore({ app });
		const { key } = createTokenSource({
			config: defineServers({ servers: [{ issuer, clientId: "cli" }] }),
			identity: { issuer, clientId: "cli", apiOrigins: [API] },
			store,
			fetch,
		});
		const lock = await holdLock((fn) => credentialStoreInternals(store).lockIdentity(key, fn));
		const broken = new Error("broken output");
		const warnings: Array<AuthWarning> = [];
		const thrower = auth.token({
			onWarning: () => {
				throw broken;
			},
		});
		await vi.waitFor(() => expect(flight()?.waiters).toBe(1));
		const other = auth.token({ onWarning: (warning) => warnings.push(warning) });
		await vi.waitFor(() => expect(flight()?.waiters).toBe(2));
		await lock.release();
		expect(await rejection(thrower)).toBe(broken);
		expect((await other).value).toBe("AT2");
		expect(warnings).toEqual([{ code: "plaintext-storage" }]);
		expect(tokenRequests()).toHaveLength(2);
	});

	it("without a keyring, a login that is stale stores nothing and reports no plaintext write", async () => {
		const { auth } = setup();
		const play = browser();
		const warnings: Array<AuthWarning> = [];
		const error = await rejection(
			auth.login({
				onUrl: async (prompt) => {
					await auth.logout();
					play.onUrl(prompt);
				},
				onCode: noCode,
				onWarning: (warning) => warnings.push(warning),
			}),
		);
		expect(error).toBeInstanceOf(StaleCommitError);
		expect(warnings).toEqual([]);
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("strict refuses to store a login without a keyring, with a typed key error", async () => {
		const { auth } = setup(undefined, { strict: true });
		const error = await rejection(auth.login({ onUrl: browser().onUrl, onCode: noCode }));
		expect(error).toBeInstanceOf(CredentialKeyError);
		expect(error).toMatchObject({ code: "credential-key", reason: "unavailable" });
		expect(await auth.status()).toEqual({ source: "none", storage: noLogins });
	});

	it("rejects a strict of the wrong type", () => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A string where `strict` takes a boolean: the runtime check is under test.
		expect(() => setup(undefined, { strict: "yes" } as never)).toThrow(OAuthConfigError);
	});
});

/**
 * The credentials file after a login, a refresh and a logout by a client without profiles, over
 * `existing` file text. Random ids are numbered by first appearance; the rest is byte for byte.
 */
async function goldenFiles(existing?: string): Promise<Array<string>> {
	const temp = tempApp();
	roots.push(temp.root);
	vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 0, 1) });
	const issuer = "https://golden.example";
	let issued = 0;
	const { fetch } = fakeFetch({
		[wellKnown(issuer)]: () => json(metadataFor(issuer)),
		[`${issuer}/token`]: () => {
			issued += 1;
			return json({ ...TOKEN, access_token: `AT${issued}`, expires_in: issued === 1 ? 1 : 3600 });
		},
		[`${issuer}/revoke`]: () => new Response(null, { status: 200 }),
	});
	const auth = createAuth({ app: temp.app, issuer, clientId: "cli", apiOrigins: [API], fetch });
	if (existing !== undefined) {
		mkdirSync(temp.dir, { recursive: true, mode: 0o700 });
		writeFileSync(join(temp.dir, "credentials.json"), existing, { mode: 0o600 });
	}
	const ids = new Map<string, string>();
	const file = () =>
		readFileSync(join(temp.dir, "credentials.json"), "utf8").replaceAll(
			/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
			(id) => ids.get(id) ?? (ids.set(id, `id-${ids.size + 1}`), `id-${ids.size}`),
		);
	await auth.login({ onUrl: browser().onUrl, onCode: noCode });
	const afterLogin = file();
	expect((await auth.token()).value).toBe("AT2");
	const afterRefresh = file();
	await auth.logout();
	return [afterLogin, afterRefresh, file()];
}

describe("without profiles", () => {
	it("an existing currentProfile key is kept like any unknown key, through login, refresh and logout", async () => {
		const existing = {
			currentProfile: { "qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": "default" },
		};
		expect(await goldenFiles(JSON.stringify(existing))).toMatchInlineSnapshot(`
			[
			  "{
				"currentProfile": {
					"qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": "default"
				},
				"version": 1,
				"storeId": "id-1",
				"encryption": {
					"kind": "plaintext"
				},
				"records": {
					"default#qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": {
						"epoch": "id-2",
						"identity": {
							"issuer": "https://golden.example",
							"clientId": "cli",
							"profile": "default",
							"apiOrigins": [
								"https://api.example.com"
							]
						},
						"generation": "id-3",
						"tokenType": "Bearer",
						"expiresAt": 1767225601000,
						"scope": "read",
						"secret": {
							"accessToken": "AT1",
							"refreshToken": "RT"
						}
					}
				}
			}
			",
			  "{
				"currentProfile": {
					"qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": "default"
				},
				"version": 1,
				"storeId": "id-1",
				"encryption": {
					"kind": "plaintext"
				},
				"records": {
					"default#qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": {
						"epoch": "id-2",
						"identity": {
							"issuer": "https://golden.example",
							"clientId": "cli",
							"profile": "default",
							"apiOrigins": [
								"https://api.example.com"
							]
						},
						"generation": "id-4",
						"tokenType": "Bearer",
						"expiresAt": 1767229200000,
						"scope": "read",
						"secret": {
							"accessToken": "AT2",
							"refreshToken": "RT"
						}
					}
				}
			}
			",
			  "{
				"currentProfile": {
					"qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": "default"
				},
				"version": 1,
				"storeId": "id-1",
				"encryption": {
					"kind": "plaintext"
				},
				"records": {
					"default#qoqhgI6SdnPNKWNZ1a3M8AuWgbwS7niCcqo8mRUmu-k": {
						"epoch": "id-5",
						"identity": {
							"issuer": "https://golden.example",
							"clientId": "cli",
							"profile": "default",
							"apiOrigins": [
								"https://api.example.com"
							]
						},
						"tombstone": true
					}
				}
			}
			",
			]
		`);
	});
});

/**
 * A client with `profiles` over `setup()`'s server: every login gets the next token, `AT1`,
 * `AT2`, and so on.
 */
function profiled(options: { env?: string; profilesEnv?: string } = {}) {
	let issued = 0;
	const world = setup((issuer) => ({
		[`${issuer}/token`]: () => {
			issued += 1;
			return json({ ...TOKEN, access_token: `AT${issued}` });
		},
	}));
	const auth = createAuth({
		app: world.app,
		issuer: world.issuer,
		clientId: "cli",
		apiOrigins: [API],
		scope: "read",
		fetch: world.fetch,
		env: options.env,
		profiles: { env: options.profilesEnv },
	});
	// The developer's own ACME_PROFILE must not pick a profile.
	if (options.profilesEnv !== undefined) {
		vi.stubEnv(options.profilesEnv, "");
	}
	const signIn = (client: Pick<typeof auth, "login">) =>
		client.login({ onUrl: browser().onUrl, onCode: noCode });
	const document = () => readCredentialsFile(join(world.dir, "credentials.json"));
	/** The profile choices the file stores, by server. */
	const chosen = () => {
		const { currentProfile } = document();
		if (!isJsonObject(currentProfile)) {
			throw new Error("The file holds no profile choice");
		}
		return currentProfile;
	};
	return { ...world, auth, signIn, document, chosen };
}

describe("profiles", () => {
	it("are absent without the profiles option, and status() names no profile", async () => {
		const { auth } = await signedIn();
		expect(Object.keys(auth).toSorted()).toEqual(["login", "logout", "status", "token"]);
		expect(await auth.status()).not.toHaveProperty("profile");
	});

	it("without the profiles option, the client reads only its token variable", async () => {
		const { auth } = await signedIn(undefined, { env: "ACME_TOKEN" });
		const env = process.env;
		const read = new Set<string | symbol>();
		process.env = new Proxy(env, {
			get: (target, name) => {
				read.add(name);
				return typeof name === "string" ? target[name] : undefined;
			},
		});
		try {
			await auth.token();
			await auth.status();
			await auth.logout();
		} finally {
			process.env = env;
		}
		expect([...read]).toEqual(["ACME_TOKEN"]);
	});

	it("without the profiles option, a currentProfile key that is not a profile choice is kept, not corrupt", async () => {
		const { auth, dir, app, issuer, fetch } = setup();
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		writeFileSync(join(dir, "credentials.json"), '{"currentProfile":"work"}', { mode: 0o600 });
		expect(await rejection(auth.token())).toMatchObject({ reason: "missing" });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode });
		await auth.logout();
		const file = readCredentialsFile(join(dir, "credentials.json"));
		expect(file.currentProfile).toBe("work");
		const profiledAuth = createAuth({
			app,
			issuer,
			clientId: "cli",
			apiOrigins: [API],
			fetch,
			profiles: {},
		});
		expect(await rejection(profiledAuth.status())).toBeInstanceOf(CredentialStoreCorruptError);
		const internals = credentialStoreInternals(credentialStore({ app }));
		for (const currentProfile of [[], { server: "../work" }, { server: 7 }]) {
			await internals.update((document) => ({
				...defined(document, "a credentials document"),
				currentProfile,
			}));
			expect(await rejection(profiledAuth.token())).toBeInstanceOf(CredentialStoreCorruptError);
			expect(await rejection(profiledAuth.profiles.list())).toBeInstanceOf(
				CredentialStoreCorruptError,
			);
			expect((await auth.status()).source).toBe("none");
		}
	});

	it("keep the client id and API origins they were created with", async () => {
		const world = setup();
		const options = {
			app: world.app,
			issuer: world.issuer,
			clientId: "cli",
			apiOrigins: [API],
			fetch: world.fetch,
			profiles: {},
		};
		const auth = createAuth(options);
		options.clientId = "other";
		options.apiOrigins.push("https://elsewhere.example");
		await auth.profile("work").login({ onUrl: browser().onUrl, onCode: noCode });
		const { records } = readCredentialsFile(join(world.dir, "credentials.json"));
		expect(
			Object.values(records).map((record) => (isJsonObject(record) ? record.identity : undefined)),
		).toEqual([{ issuer: world.issuer, clientId: "cli", profile: "work", apiOrigins: [API] }]);
		expect(await auth.profiles.list()).toEqual([{ name: "work", current: true }]);
	});

	it("token() and status() read the file once, so the current profile and its login are one snapshot", async () => {
		const { auth, signIn, dir } = profiled();
		await signIn(auth.profile("work"));
		await auth.profiles.use("work");
		const file = join(dir, "credentials.json");
		const fileReads = recordFileReads();
		expect((await auth.token()).value).toBe("AT1");
		expect(fileReads.filter((path) => path === file)).toHaveLength(1);
		fileReads.length = 0;
		expect(await auth.status()).toMatchObject({ source: "login", profile: { name: "work" } });
		expect(fileReads.filter((path) => path === file)).toHaveLength(1);
	});

	it("a profile with a login only for another client id is missing, not a mismatch", async () => {
		const { auth, signIn, app, issuer, fetch } = profiled();
		await signIn(auth.profile("work"));
		const other = createAuth({
			app,
			issuer,
			clientId: "other",
			apiOrigins: [API],
			fetch,
			profiles: {},
		});
		const error = await rejection(other.profile("work").token());
		expect(error).toBeInstanceOf(LoginRequiredError);
		expect(error).toMatchObject({ reason: "missing" });
		expect(await other.profile("work").status()).toMatchObject({ source: "none" });
		expect(await other.profiles.list()).toEqual([]);
	});

	it("list() shows only logins that profile() can reach", async () => {
		const { auth, signIn, app, issuer, fetch } = profiled();
		await signIn(auth.profile("work"));
		const config = defineServers({ servers: [{ issuer, clientId: "cli" }] });
		const store = credentialStore({ app });
		for (const profile of ["a".repeat(100), "bad\nname", "\u001b[31mred"]) {
			await storeLogin(
				createTokenSource({
					config,
					identity: { issuer, clientId: "cli", apiOrigins: [API], profile },
					store,
					fetch,
				}),
			);
		}
		const internals = credentialStoreInternals(store);
		// The work login copied to the key of "moved": its identity does not match the key.
		await internals.update((document) => {
			const current = defined(document, "a credentials document");
			const entry = Object.entries(current.records).find(([name]) => name.startsWith("work#"));
			if (!entry) {
				throw new Error("The fixture has no work login");
			}
			const [key, record] = entry;
			const moved = key.replace("work#", "moved#");
			return { ...current, records: { ...current.records, [moved]: record } };
		});
		expect(await auth.profiles.list()).toEqual([{ name: "work", current: true }]);
	});

	it("use() refuses a corrupt login or one that belongs to another profile, writing nothing", async () => {
		const { auth, signIn, app, dir } = profiled();
		await signIn(auth.profile("personal"));
		const internals = credentialStoreInternals(credentialStore({ app }));
		const copy = (name: string, value: (raw: JsonObject) => JsonObject) =>
			internals.update((document) => {
				const current = defined(document, "a credentials document");
				const entry = Object.entries(current.records).find(([k]) => k.startsWith("personal#"));
				if (!entry || !isJsonObject(entry[1])) {
					throw new Error("The fixture has no personal login");
				}
				const [key, raw] = entry;
				const target = key.replace("personal#", `${name}#`);
				return { ...current, records: { ...current.records, [target]: value(raw) } };
			});
		await copy("work", (raw) => raw);
		await copy("broken", (raw) => ({ ...raw, secret: { accessToken: 7 } }));
		const file = join(dir, "credentials.json");
		const before = readFileSync(file, "utf8");
		expect(await rejection(auth.profiles.use("work"))).toBeInstanceOf(CredentialMismatchError);
		expect(await rejection(auth.profiles.use("broken"))).toBeInstanceOf(
			CredentialStoreCorruptError,
		);
		expect(readFileSync(file, "utf8")).toBe(before);
	});

	it("an aborted login() or logout() of the current profile fails with AbortError before reading the file", async () => {
		const { auth, dir } = profiled();
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		writeFileSync(join(dir, "credentials.json"), "{ not json", { mode: 0o600 });
		const signal = AbortSignal.abort();
		expect(await rejection(auth.logout({ signal }))).toBeInstanceOf(AbortError);
		expect(await rejection(auth.login({ signal, onUrl: noUrl, onCode: noCode }))).toBeInstanceOf(
			AbortError,
		);
	});

	it("a profile's status() hands out a copy of its profile", async () => {
		const { auth } = profiled();
		const work = auth.profile("work");
		const status = await work.status();
		const handedOut: { name: string } = defined(status.profile, "a profile");
		handedOut.name = "x".repeat(100);
		expect((await work.status()).profile).toEqual({ name: "work", via: "argument" });
		expect((await rejection(work.token())).message).toContain('"work"');
	});

	it("validates the profiles option", async () => {
		const base = { app: "acme", issuer: "https://as.example", clientId: "cli", apiOrigins: [API] };
		for (const profiles of [null, [], "work", { env: "" }, { env: " " }, { env: 7 }]) {
			const created = Promise.resolve().then(() =>
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Values that are not profiles options: the runtime check is under test.
				createAuth({ ...base, profiles: profiles as never }),
			);
			expect(await configReason(created)).toBe("invalid-option");
		}
		// A token in the profile variable would become a profile name, stored in plaintext.
		for (const profilesEnv of ["ACME_TOKEN", "acme_token"]) {
			const shared = Promise.resolve().then(() =>
				createAuth({ ...base, env: "ACME_TOKEN", profiles: { env: profilesEnv } }),
			);
			expect(await configReason(shared)).toBe("invalid-option");
		}
		const noOrigins = Promise.resolve().then(() =>
			createAuth({ ...base, apiOrigins: [], profiles: {} }),
		);
		expect(await configReason(noOrigins)).toBe("invalid-option");
		const auth = createAuth({ ...base, profiles: {} });
		expect(Object.isFrozen(auth) && Object.isFrozen(auth.profiles)).toBe(true);
		expect(Object.keys(auth).toSorted()).toEqual([
			"login",
			"logout",
			"profile",
			"profiles",
			"status",
			"token",
		]);
	});

	it("keep two logins side by side, each with its own token, refresh and logout, detached", async () => {
		const { auth, signIn, tokenRequests } = profiled();
		const { profile } = auth;
		const work = profile("work");
		await signIn(auth);
		await signIn(work);
		await auth.profiles.use("default");
		expect((await auth.token()).value).toBe("AT1");
		expect((await profile("default").token()).value).toBe("AT1");
		const { token } = work;
		const workToken = await token();
		expect(workToken.value).toBe("AT2");
		expect((await refreshed(workToken)).value).toBe("AT3");
		expect((await auth.token()).value).toBe("AT1");
		expect(tokenRequests().map((request) => request.body.get("grant_type"))).toEqual([
			"authorization_code",
			"authorization_code",
			"refresh_token",
		]);
		expect(await work.status()).toMatchObject({
			source: "login",
			profile: { name: "work", via: "argument" },
		});
		expect(await work.logout()).toEqual({ local: "deleted", remote: "revoked" });
		expect(await work.status()).toMatchObject({ source: "none" });
		expect((await auth.token()).value).toBe("AT1");
		expect(await auth.profiles.list()).toEqual([{ name: "default", current: true }]);
	});

	it("pick the current profile: argument, then the env variable, then use(), then default", async () => {
		const { auth, signIn } = profiled({ profilesEnv: "ACME_PROFILE" });
		vi.stubEnv("ACME_PROFILE", "");
		const via = async (client: Pick<typeof auth, "status"> = auth) =>
			(await client.status()).profile;
		expect(await via()).toEqual({ name: "default", via: "default" });
		expect(await via(auth.profile())).toEqual({ name: "default", via: "default" });
		await signIn(auth.profile("work"));
		await auth.profiles.use("work");
		expect(await via()).toEqual({ name: "work", via: "current" });
		vi.stubEnv("ACME_PROFILE", " personal\n");
		expect(await via()).toEqual({ name: "personal", via: "env" });
		expect(await via(auth.profile(undefined))).toEqual({ name: "personal", via: "env" });
		expect(await via(auth.profile("work"))).toEqual({ name: "work", via: "argument" });
		vi.stubEnv("ACME_PROFILE", "  ");
		expect(await via()).toEqual({ name: "work", via: "current" });
		expect((await auth.token()).value).toBe("AT1");
	});

	it("a profile with no login is told to log in, by name, however it was picked", async () => {
		const { auth } = profiled({ profilesEnv: "ACME_PROFILE" });
		const missing = async (client: Pick<typeof auth, "token" | "status">, name: string) => {
			const error = await rejection(client.token());
			expect(error).toBeInstanceOf(LoginRequiredError);
			expect(error).toMatchObject({ reason: "missing" });
			expect(error.message).toContain(`"${name}"`);
			expect(await client.status()).toMatchObject({ source: "none" });
		};
		await missing(auth, "default");
		await missing(auth.profile("work"), "work");
		vi.stubEnv("ACME_PROFILE", "personal");
		await missing(auth, "personal");
	});

	it("an env token wins for every profile, and status() then reads no file", async () => {
		const { auth, signIn, dir } = profiled({ env: "ACME_TOKEN", profilesEnv: "ACME_PROFILE" });
		await signIn(auth);
		vi.stubEnv("ACME_TOKEN", "ENV_TOKEN");
		vi.stubEnv("ACME_PROFILE", "personal");
		writeFileSync(join(dir, "credentials.json"), "{ not json");
		for (const client of [auth, auth.profile("work"), auth.profile()]) {
			expect(await client.token()).toEqual({ value: "ENV_TOKEN", source: "env" });
			expect(await client.status()).toEqual({ source: "env" });
		}
	});

	it("list() shows this server's logins by name, from the file only", async () => {
		const keyring = fakeKeyring();
		const { auth, signIn, app, requests } = profiled();
		await signIn(auth.profile("work"));
		await signIn(auth.profile("b-side"));
		await signIn(auth.profile("default"));
		await auth.profile("b-side").logout();
		const otherIssuer = uniqueIssuer();
		await storeLogin(
			createTokenSource({
				config: defineServers({ servers: [{ issuer: otherIssuer, clientId: "cli" }] }),
				identity: { issuer: otherIssuer, clientId: "cli", apiOrigins: [API], profile: "elsewhere" },
				store: credentialStore({ app, keyring: {} }),
			}),
		);
		const before = { requests: requests.length, keyring: keyring.calls.length };
		const { list } = auth.profiles;
		expect(await list()).toEqual([
			{ name: "default", current: true },
			{ name: "work", current: false },
		]);
		expect({ requests: requests.length, keyring: keyring.calls.length }).toEqual(before);
	});

	it("use() remembers a profile with a login, and refuses one without, writing nothing", async () => {
		const keyring = fakeKeyring();
		const { auth, signIn, document, chosen, dir } = profiled();
		await signIn(auth.profile("work"));
		await signIn(auth.profile("gone"));
		await auth.profile("gone").logout();
		const { use } = auth.profiles;
		for (const name of ["nobody", "gone"]) {
			const before = readFileSync(join(dir, "credentials.json"), "utf8");
			const error = await rejection(use(name));
			expect(error).toBeInstanceOf(LoginRequiredError);
			expect(error).toMatchObject({ reason: "missing" });
			expect(error.message).toContain(`"${name}"`);
			expect(readFileSync(join(dir, "credentials.json"), "utf8")).toBe(before);
		}
		expect(await rejection(use("work", { signal: AbortSignal.abort() }))).toBeInstanceOf(
			AbortError,
		);
		expect(await auth.profiles.list()).toEqual([{ name: "work", current: false }]);
		expect(await use("work")).toBeUndefined();
		expect(await auth.profiles.list()).toEqual([{ name: "work", current: true }]);
		expect((await auth.token()).value).toBe("AT1");
		// The file stays encrypted; the remembered profile is not a secret.
		expect(document().encryption).toMatchObject({ kind: "aes-256-gcm" });
		expect(Object.values(chosen())).toEqual(["work"]);
		expect(keyring.writes()).toBe(1);
	});

	it("use() keeps every stored choice, one keyed `__proto__` included", async () => {
		const { auth, signIn, chosen, app } = profiled();
		await signIn(auth.profile("work"));
		const internals = credentialStoreInternals(credentialStore({ app }));
		await internals.update((stored) => ({
			...defined(stored, "a credentials document"),
			currentProfile: JSON.parse('{"__proto__":"other"}'),
		}));
		await auth.profiles.use("work");
		const choices = chosen();
		expect(Object.keys(choices)).toHaveLength(2);
		expect(Object.getOwnPropertyDescriptor(choices, "__proto__")?.value).toBe("other");
		expect(Object.values(choices)).toContain("work");
	});

	it("the current profile survives other profiles' refreshes and logouts, and its own logout clears it", async () => {
		const { auth, signIn, document } = profiled();
		await signIn(auth.profile("work"));
		const personal = auth.profile("personal");
		await signIn(personal);
		await auth.profiles.use("work");
		await refreshed(await personal.token());
		await personal.logout();
		expect((await auth.status()).profile).toEqual({ name: "work", via: "current" });
		await auth.profile("work").logout();
		expect((await auth.status()).profile).toEqual({ name: "default", via: "default" });
		expect(document()).not.toHaveProperty("currentProfile");
	});

	it("a login makes its profile the current one, in the write that stores it", async () => {
		const { auth, signIn, chosen } = profiled({ profilesEnv: "ACME_PROFILE" });
		vi.stubEnv("ACME_PROFILE", "");
		const current = async () => (await auth.status()).profile;
		await signIn(auth.profile("work"));
		expect(await current()).toEqual({ name: "work", via: "current" });
		expect((await auth.token()).value).toBe("AT1");
		// A function's name, a given name, and the profile the variable picks for one run.
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, profile: () => "octocat" });
		expect(await current()).toEqual({ name: "octocat", via: "current" });
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, profile: "personal" });
		expect(await current()).toEqual({ name: "personal", via: "current" });
		vi.stubEnv("ACME_PROFILE", "ci");
		await signIn(auth);
		vi.stubEnv("ACME_PROFILE", "");
		expect(await current()).toEqual({ name: "ci", via: "current" });
		// The current profile's own login keeps it.
		await signIn(auth);
		expect(Object.values(chosen())).toEqual(["ci"]);
		expect(await auth.profiles.list()).toEqual([
			{ name: "ci", current: true },
			{ name: "octocat", current: false },
			{ name: "personal", current: false },
			{ name: "work", current: false },
		]);
	});

	it("a login that stores nothing leaves the current profile, and a client without profiles records none", async () => {
		const { auth, signIn } = profiled();
		await signIn(auth.profile("work"));
		// A logout of the profile while the user signs in makes its login stale.
		const stale = await rejection(
			auth.login({
				onCode: noCode,
				profile: "personal",
				onUrl: async (prompt) => {
					await auth.profile("personal").logout();
					browser().onUrl(prompt);
				},
			}),
		);
		expect(stale).toBeInstanceOf(StaleCommitError);
		expect((await auth.status()).profile).toEqual({ name: "work", via: "current" });
		const unprofiled = setup();
		await unprofiled.auth.login({ onUrl: browser().onUrl, onCode: noCode });
		expect(
			JSON.parse(readFileSync(join(unprofiled.dir, "credentials.json"), "utf8")),
		).not.toHaveProperty("currentProfile");
	});

	it("login({ profile }) stores the login as the profile a function names from the new tokens, or as a given name", async () => {
		const { auth } = profiled();
		const seen: Array<string> = [];
		await auth.login({
			onUrl: browser().onUrl,
			onCode: noCode,
			profile: async (tokens) => {
				seen.push(tokens.accessToken);
				return "octocat";
			},
		});
		expect(seen).toEqual(["AT1"]);
		expect(await auth.profiles.list()).toEqual([{ name: "octocat", current: true }]);
		expect((await auth.token()).value).toBe("AT1");
		await auth.login({ onUrl: browser().onUrl, onCode: noCode, profile: "work" });
		expect((await auth.profile("work").token()).value).toBe("AT2");
		expect(await auth.status()).toMatchObject({
			source: "login",
			profile: { name: "work", via: "current" },
		});
	});

	it("login({ profile }) is read only by the client's own login(), not by a profile's or the current one's", async () => {
		const { auth } = profiled();
		// Not a fresh literal, so TypeScript allows the extra property.
		const options = { onUrl: browser().onUrl, onCode: noCode, profile: "personal" };
		await auth.profile().login(options);
		await auth.profile("work").login({ ...options, onUrl: browser().onUrl });
		expect(await auth.profiles.list()).toEqual([
			{ name: "default", current: false },
			{ name: "work", current: true },
		]);
		const { auth: unprofiled } = setup();
		await unprofiled.login({ ...options, onUrl: browser().onUrl });
		expect(await unprofiled.status()).toMatchObject({ source: "login" });
	});

	it("login({ profile }) stores nothing when the function throws, is aborted or names a bad profile", async () => {
		const { auth, requests } = profiled();
		const thrown = new Error("no account");
		const login = (profile: ProfileLoginOptions["profile"], signal?: AbortSignal) =>
			auth.login({ onUrl: browser().onUrl, onCode: noCode, profile, signal });
		expect(
			await rejection(
				login(() => {
					throw thrown;
				}),
			),
		).toBe(thrown);
		expect(await configReason(login(async () => "a/b"))).toBe("invalid-option");
		const controller = new AbortController();
		const pending = login(() => {
			queueMicrotask(() => controller.abort());
			return new Promise<string>(() => {});
		}, controller.signal);
		expect(await rejection(pending)).toBeInstanceOf(AbortError);
		expect(await auth.profiles.list()).toEqual([]);
		// A logout of the named profile while the user signs in is not undone.
		let loggedOut: unknown;
		const stale = await rejection(
			login(async () => {
				loggedOut = await auth.profile("work").logout();
				return "work";
			}),
		);
		expect(loggedOut).toEqual({ local: "absent", remote: "skipped" });
		expect(stale).toBeInstanceOf(StaleCommitError);
		expect(await auth.profiles.list()).toEqual([]);
		// A bad name given up front is refused before any request.
		const before = requests.length;
		const error = await rejection(login(".work"));
		expect(error).toMatchObject({ reason: "invalid-option" });
		expect(error.message).not.toContain(".work");
		expect(requests).toHaveLength(before);
	});

	it("refuse a bad name where it is received, without echoing it", async () => {
		const { auth } = profiled({ profilesEnv: "ACME_PROFILE" });
		const long = "a".repeat(65);
		/** The messages of the errors a bad `name` gets: as an argument, and from the variable. */
		const refusals = async (name: string) => {
			let error: unknown;
			try {
				auth.profile(name);
			} catch (error_) {
				error = error_;
			}
			if (!(error instanceof Error)) {
				throw new Error("Expected profile() to throw an error", { cause: error });
			}
			expect(error).toMatchObject({ code: "oauth-config", reason: "invalid-option" });
			expect(await configReason(auth.profiles.use(name))).toBe("invalid-option");
			vi.stubEnv("ACME_PROFILE", name === "" ? "." : name);
			const fromEnv = await rejection(auth.token());
			expect(fromEnv).toMatchObject({ reason: "invalid-option" });
			expect(fromEnv.message).toContain("ACME_PROFILE");
			return [error.message, fromEnv.message];
		};
		// Every message contains the empty name, so only its refusal is checked.
		await refusals("");
		for (const name of [".work", "-work", "a/b", "a b", "wörk", "a#b", long]) {
			for (const message of await refusals(name)) {
				expect(message).not.toContain(name);
			}
		}
		vi.stubEnv("ACME_PROFILE", "");
		for (const name of ["a", "A_b-1.2", "0", "_x", "a".repeat(64)]) {
			expect(await auth.profile(name).status()).toMatchObject({ profile: { name } });
		}
	});
});
