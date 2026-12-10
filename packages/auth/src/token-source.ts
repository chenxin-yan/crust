import { isJsonObject } from "@crustjs/utils/json";

import { isAuthConfig } from "./config.ts";
import {
	accepts,
	credentialStoreInternals,
	currentProfiles,
	emptyDocument,
	newId,
	parseRecord,
	recordKey,
	serializeRecord,
	serverKey,
	tombstone,
	withCurrentProfiles,
	withFileKey,
} from "./credentials.ts";
import type {
	CredentialsDocument,
	LiveRecord,
	PlainSecret,
	StoredIdentity,
	StoredRecord,
} from "./credentials.ts";
import { discover } from "./discovery.ts";
import { checkIssuer, checkUrl } from "./endpoint.ts";
import {
	AbortError,
	CredentialMismatchError,
	CredentialStoreCorruptError,
	LoginInProgressError,
	LoginRequiredError,
	NetworkError,
	OAuthConfigError,
	OAuthError,
	RefreshFailedError,
	RefreshOutcomeUnknownError,
	StaleCommitError,
	TimeoutError,
} from "./errors.ts";
import { throwIfAborted, unsentRequests } from "./http.ts";
import { createTokenClient, redacted } from "./token-client.ts";
import type {
	AccessToken,
	AuthWarning,
	Credential,
	LoginTicket,
	LogoutResult,
	TokenSet,
	TokenSource,
	TokenSourceOptions,
} from "./types.ts";

// Token sources. Every lifecycle change holds
// the credential's identity lock, then makes one synchronous `store.update()` that rechecks
// the lifecycle (storeId, epoch, generation) and throws to write nothing. A secret is encrypted
// before that update, under a key picked before it; the update rechecks the file's key too.

/** RFC 6749 §5.2 token-endpoint error codes: proof the request was refused, not processed. */
const TOKEN_ERROR_CODES: ReadonlySet<string> = new Set([
	"invalid_request",
	"invalid_client",
	"invalid_grant",
	"unauthorized_client",
	"unsupported_grant_type",
	"invalid_scope",
]);

interface Flight {
	/** The token, and whether the refresh stored it in plaintext, which each waiter reports. */
	readonly promise: Promise<{ token: AccessToken; plaintext: boolean }>;
	readonly controller: AbortController;
	waiters: number;
}

/** In-process single-flight refreshes, by credentials file and key. */
export const refreshFlights: Map<string, Flight> = new Map();
/** Open login tickets, by credentials file and key. */
const openLogins = new Set<string>();

/** What `createAuth()` needs of a token source; kept off the public object. */
interface TokenSourceInternals {
	/**
	 * The live record's expiry and scope in `document`, a snapshot of the file, checked like
	 * `get()`: no login → `LoginRequiredError` (`missing`), a login for another identity →
	 * `CredentialMismatchError`, a corrupt record → `CredentialStoreCorruptError`.
	 */
	storedLogin(document: CredentialsDocument | undefined): {
		expiresAt: number | undefined;
		scope: string | undefined;
	};
	/** `get()` from `document`, a snapshot of the file; a refresh still rereads it under the lock. */
	get(
		document: CredentialsDocument | undefined,
		options: {
			signal?: AbortSignal | undefined;
			baseUrl?: string | undefined;
			onWarning?: OnWarning | undefined;
		},
	): Promise<AccessToken>;
	/** `forceRefresh()`, reporting a plaintext write to `onWarning`. */
	forceRefresh(options: {
		signal?: AbortSignal | undefined;
		ifGeneration?: string;
		baseUrl?: string | undefined;
		onWarning?: OnWarning | undefined;
	}): Promise<AccessToken>;
	/**
	 * `beginLogin()`, whose commit reports a plaintext write to `onWarning`. With `observedIn`, an
	 * earlier snapshot of the file, the commit is stale against that snapshot instead of the file
	 * as it is now.
	 */
	beginLogin(options: {
		signal?: AbortSignal | undefined;
		onWarning?: OnWarning | undefined;
		observedIn?: CredentialsDocument | undefined;
	}): Promise<LoginTicket>;
}

/** A call's own receiver of a plaintext write, told once the write succeeded. */
type OnWarning = (warning: AuthWarning) => void;

const sourceInternals = new WeakMap<TokenSource, TokenSourceInternals>();

/** The internals of a source from `createTokenSource()`; anything else is refused. */
export function tokenSourceInternals(source: TokenSource): TokenSourceInternals {
	const found = sourceInternals.get(source);
	if (!found) {
		throw new TypeError("Pass a token source returned by createTokenSource()");
	}
	return found;
}

const accessToken = (value: string, generation: string): AccessToken =>
	redacted({ value, generation }, ["value"]);

/** Rejects with {@link AbortError} on `signal` without stopping `promise`, which others share. */
function detach<T>(promise: Promise<T>, signal: AbortSignal | undefined, onAbort: () => void) {
	if (!signal) {
		return promise;
	}
	return new Promise<T>((resolve, reject) => {
		const abort = () => {
			onAbort();
			reject(new AbortError());
		};
		if (signal.aborted) {
			abort();
			return;
		}
		signal.addEventListener("abort", abort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
	});
}

const optionsError = (message: string) => new OAuthConfigError("invalid-option", message);

/**
 * The tokens of a login's token set. Each field is read once, in the order it is checked, so a
 * getter can't change a token between its check and its use, and nothing after a failed check runs.
 */
function loginSecret(tokens: TokenSet): PlainSecret {
	if (typeof tokens !== "object" || tokens === null) {
		throw optionsError("Pass the token set of a login");
	}
	const { accessToken: token } = tokens;
	if (typeof token !== "string" || token === "" || tokens.tokenType !== "Bearer") {
		throw optionsError("Pass the token set of a login");
	}
	const { refreshToken } = tokens;
	if (refreshToken !== undefined && (typeof refreshToken !== "string" || refreshToken === "")) {
		throw optionsError("Pass the token set of a login");
	}
	return { accessToken: token, refreshToken };
}

/** The configured identity, validated without I/O. */
export function checkIdentity(
	options: Pick<TokenSourceOptions, "config" | "identity">,
): StoredIdentity {
	const { config, identity } = options;
	if (!isAuthConfig(config)) {
		throw optionsError("Pass a config returned by defineServers()");
	}
	if (typeof identity !== "object" || identity === null) {
		throw optionsError("Pass an identity");
	}
	const { issuer, clientId, profile = "default", apiOrigins } = identity;
	const entry = config.servers.find((server) => server.issuer === issuer);
	if (!entry && !config.allowCustomIssuers) {
		throw new OAuthConfigError("unknown-issuer", "The issuer is not one of the configured servers");
	}
	const devOrigin = checkIssuer(issuer, entry?.allowInsecureLoopback ?? false);
	if (typeof clientId !== "string" || clientId === "") {
		throw optionsError("identity.clientId must be a non-empty string");
	}
	if (typeof profile !== "string" || profile === "") {
		throw optionsError("identity.profile must be a non-empty string");
	}
	if (!Array.isArray(apiOrigins) || apiOrigins.length === 0) {
		throw optionsError("identity.apiOrigins must list at least one origin");
	}
	const origins = apiOrigins.map(
		(origin) => new URL(checkUrl(origin, "apiOrigins", devOrigin)).origin,
	);
	return { issuer, clientId, profile, apiOrigins: [...new Set(origins)].toSorted() };
}

/**
 * Refuse a `baseUrl` whose origin is not one of the normalized `apiOrigins`; `env` names the
 * variable a token that was not stored came from. Without `baseUrl`, nothing is checked.
 */
export function checkOrigin(
	apiOrigins: ReadonlyArray<string>,
	baseUrl: string | undefined,
	env?: string,
): void {
	if (baseUrl === undefined) {
		return;
	}
	let origin: string;
	try {
		origin = new URL(baseUrl).origin;
	} catch {
		throw new OAuthConfigError("invalid-url", "baseUrl must be an absolute URL");
	}
	if (!apiOrigins.includes(origin)) {
		throw new CredentialMismatchError("origin", env);
	}
}

/** Why `stored` is not `configured`, or `undefined` when they are the same identity. */
function mismatch(stored: StoredIdentity, configured: StoredIdentity) {
	if (stored.issuer !== configured.issuer) {
		return "issuer";
	}
	if (stored.clientId !== configured.clientId) {
		return "client";
	}
	if (stored.profile !== configured.profile) {
		return "profile";
	}
	const origins = stored.apiOrigins.toSorted();
	return origins.join(" ") === configured.apiOrigins.join(" ") ? undefined : "origin";
}

/**
 * A token source for one credential in `store`: reads, refreshes, logs in and logs out.
 * Creating it does no I/O.
 */
export function createTokenSource(options: TokenSourceOptions): TokenSource {
	return tokenSource(options, false);
}

/**
 * `createTokenSource()`, or with `profiles` the source of a `createAuth()` profile: a missing
 * record is missing even when another server's login has the same profile, a login makes its
 * profile the current one, and a logout forgets the profile if it is the current one.
 */
export function tokenSource(options: TokenSourceOptions, profiles: boolean): TokenSource {
	const identity = checkIdentity(options);
	const store = credentialStoreInternals(options.store);
	const { config } = options;
	const skewMs = options.skewMs ?? 30_000;
	const fetchImpl = options.fetch;
	const key = recordKey(identity);
	const id = `${store.path}\0${key}`;
	const discoverServer = (signal: AbortSignal | undefined) =>
		discover(config, identity.issuer, { signal, fetch: fetchImpl, clientId: identity.clientId });

	/**
	 * This key's record, live and of this identity, with the document it is in; else the error
	 * that says why not.
	 */
	function liveRecord(document: CredentialsDocument | undefined, baseUrl?: string) {
		if (document === undefined) {
			throw new LoginRequiredError("missing");
		}
		const raw = document.records[key];
		if (raw === undefined) {
			// Logged in to the same profile at another issuer or client id.
			for (const [otherKey, value] of Object.entries(profiles ? {} : document.records)) {
				const other = otherKey === key ? undefined : parseRecord(value);
				if (other && !other.tombstone && other.identity.profile === identity.profile) {
					throw new CredentialMismatchError(mismatch(other.identity, identity) ?? "origin");
				}
			}
			throw new LoginRequiredError("missing");
		}
		const record = parseRecord(raw);
		if (!record) {
			throw new CredentialStoreCorruptError(store.path, { key });
		}
		if (record.tombstone) {
			throw new LoginRequiredError("missing");
		}
		const reason = mismatch(record.identity, identity);
		if (reason) {
			throw new CredentialMismatchError(reason);
		}
		checkOrigin(identity.apiOrigins, baseUrl);
		return { document, record };
	}

	/** The record this refresh observed, with its document, while the document still holds it. */
	function unchanged(
		document: CredentialsDocument | undefined,
		storeId: string,
		observed: LiveRecord,
	) {
		if (!document || document.storeId !== storeId) {
			return undefined;
		}
		const record = parseRecord(document.records[key]);
		return record &&
			!record.tombstone &&
			record.epoch === observed.epoch &&
			record.generation === observed.generation
			? { document, record }
			: undefined;
	}

	const withRecord = (document: CredentialsDocument, record: StoredRecord) => ({
		...document,
		records: { ...document.records, [key]: serializeRecord(record) },
	});

	/** The access token of this key's live `record` in `document`. */
	async function tokenOf(
		document: CredentialsDocument,
		record: LiveRecord,
		signal: AbortSignal | undefined,
	) {
		const { accessToken: value } = await store.reveal(document, key, record, signal);
		return accessToken(value, record.generation);
	}

	/**
	 * Refreshes the credential observed at `generation` under the identity lock.
	 * `signal` (all waiters gone) is observed only until the mark is written.
	 */
	async function refresh(
		generation: string,
		signal: AbortSignal,
	): Promise<{ token: AccessToken; plaintext: boolean }> {
		return store.lockIdentity(
			key,
			async () => {
				const { document, record } = liveRecord(await store.read());
				// With the lock held, a mark's refresh is no longer running: its outcome is unknown.
				if (record.refreshInProgress) {
					throw new RefreshOutcomeUnknownError();
				}
				// Another process or source refreshed or logged in meanwhile: use its token.
				if (record.generation !== generation) {
					return { token: await tokenOf(document, record, signal), plaintext: false };
				}
				// The keys come first: one that can't be read or created stops the refresh unmarked.
				const secret = await store.reveal(document, key, record, signal);
				if (secret.refreshToken === undefined) {
					throw new LoginRequiredError("expired");
				}
				const writeKey = await store.writeKey(document, false, signal);
				const server = await discoverServer(signal);
				throwIfAborted(signal);
				const storeId = document.storeId;
				try {
					await store.update((current) => {
						const found = unchanged(current, storeId, record);
						if (!found || !accepts(found.document, writeKey)) {
							throw new RefreshFailedError();
						}
						const mark = { generation, since: new Date().toISOString() };
						return withRecord(found.document, {
							...found.record,
							refreshInProgress: mark,
						});
					}, signal);
				} catch (error) {
					if (error instanceof AbortError || error instanceof CredentialStoreCorruptError) {
						throw error;
					}
					throw new RefreshFailedError();
				}
				// From here on nothing cancels the refresh: the server may rotate the token.
				let tokens: TokenSet;
				try {
					tokens = await createTokenClient(server, { fetch: fetchImpl }).refresh(
						secret.refreshToken,
						{ resource: record.resource },
					);
				} catch (error) {
					throw await failedRefresh(error, storeId, record);
				}
				try {
					const next = await store.withSecret(
						writeKey,
						key,
						{
							...record,
							generation: newId(),
							refreshInProgress: undefined,
							expiresAt: tokens.expiresAt,
							// A response without scope keeps the granted scope.
							scope: tokens.scope ?? record.scope,
						},
						// The old refresh token stays when the server sent none.
						{
							accessToken: tokens.accessToken,
							refreshToken: tokens.refreshToken ?? secret.refreshToken,
						},
					);
					await store.update((current) => {
						const found = unchanged(current, storeId, record);
						if (!found?.record.refreshInProgress || !accepts(found.document, writeKey)) {
							throw new LoginRequiredError("store-changed");
						}
						return withRecord(withFileKey(found.document, writeKey).document, next);
					});
					return {
						token: accessToken(tokens.accessToken, next.generation),
						plaintext: writeKey.kind === "plaintext",
					};
				} catch (error) {
					// The tokens are discarded; the mark stays unless a reset removed the record.
					throw error instanceof LoginRequiredError ? error : new RefreshOutcomeUnknownError();
				}
			},
			signal,
		);
	}

	/**
	 * The error of a refresh that failed after its mark was written. Only a failure that proves
	 * the server did not rotate the token clears the mark; any other is uncertain.
	 */
	async function failedRefresh(error: unknown, storeId: string, record: LiveRecord) {
		const refused =
			error instanceof OAuthError &&
			TOKEN_ERROR_CODES.has(error.code) &&
			(error.status === 400 || (error.status === 401 && error.code === "invalid_client"));
		const unsent =
			(error instanceof NetworkError && unsentRequests.has(error)) ||
			error instanceof OAuthConfigError;
		if (!refused && !unsent) {
			return new RefreshOutcomeUnknownError();
		}
		try {
			await store.update((current) => {
				const found = unchanged(current, storeId, record);
				if (!found?.record.refreshInProgress) {
					throw new RefreshFailedError();
				}
				return withRecord(found.document, {
					...found.record,
					refreshInProgress: undefined,
				});
			});
		} catch {
			// The mark stays: the next use reports an uncertain refresh, which is safe.
		}
		if (error instanceof OAuthError && error.code === "invalid_grant") {
			return new LoginRequiredError("invalid-grant");
		}
		return error instanceof OAuthError ? error : new RefreshFailedError();
	}

	/**
	 * Joins this credential's refresh in this process, or starts it. A plaintext write is
	 * reported to each waiter's own `onWarning` once the refresh is done, never to one that left.
	 */
	async function sharedRefresh(
		generation: string,
		signal: AbortSignal | undefined,
		onWarning: OnWarning | undefined,
	): Promise<AccessToken> {
		let flight = refreshFlights.get(id);
		if (!flight) {
			const controller = new AbortController();
			const promise = refresh(generation, controller.signal).finally(() => {
				if (refreshFlights.get(id) === flight) {
					refreshFlights.delete(id);
				}
			});
			promise.catch(() => {});
			flight = { promise, controller, waiters: 0 };
			refreshFlights.set(id, flight);
		}
		const joined = flight;
		joined.waiters += 1;
		const { token, plaintext } = await detach(joined.promise, signal, () => {
			joined.waiters -= 1;
			// Until the mark is written, the refresh stops when its last waiter leaves.
			if (joined.waiters === 0) {
				joined.controller.abort(new AbortError());
			}
		});
		if (plaintext) {
			onWarning?.({ code: "plaintext-storage" });
		}
		return token;
	}

	async function getFrom(
		snapshot: CredentialsDocument | undefined,
		signal: AbortSignal | undefined,
		baseUrl: string | undefined,
		onWarning: OnWarning | undefined,
	) {
		const { document, record } = liveRecord(snapshot, baseUrl);
		// A mark read without the lock may be a refresh still running elsewhere: wait for the lock.
		const fresh =
			!record.refreshInProgress &&
			(record.expiresAt === undefined || Date.now() < record.expiresAt - skewMs);
		return fresh
			? tokenOf(document, record, signal)
			: sharedRefresh(record.generation, signal, onWarning);
	}

	async function readRecord(signal: AbortSignal | undefined, baseUrl: string | undefined) {
		throwIfAborted(signal);
		return liveRecord(await store.read(), baseUrl);
	}

	async function revoke(
		tokens: { accessToken: string; refreshToken: string | undefined },
		signal: AbortSignal | undefined,
	): Promise<LogoutResult["remote"]> {
		try {
			const server = await discoverServer(signal);
			if (!server.revocationEndpoint) {
				return "unsupported";
			}
			const client = createTokenClient(server, { fetch: fetchImpl });
			if (tokens.refreshToken === undefined) {
				await client.revoke(tokens.accessToken, { tokenTypeHint: "access_token", signal });
				return "revoked";
			}
			await client.revoke(tokens.refreshToken, { tokenTypeHint: "refresh_token", signal });
			// The access token too, where the server can revoke one.
			await client
				.revoke(tokens.accessToken, { tokenTypeHint: "access_token", signal })
				.catch((error: unknown) => {
					if (!(error instanceof OAuthError && error.code === "unsupported_token_type")) {
						throw error;
					}
				});
			return "revoked";
		} catch (error) {
			const unanswered =
				error instanceof AbortError ||
				error instanceof TimeoutError ||
				(error instanceof NetworkError && !unsentRequests.has(error));
			return unanswered ? "unknown" : "failed";
		}
	}

	// Not annotated: the internals reuse its methods with their wider options.
	const source = Object.freeze({
		key,

		async get({ signal, baseUrl }: { signal?: AbortSignal; baseUrl?: string } = {}) {
			throwIfAborted(signal);
			return getFrom(await store.read(), signal, baseUrl, undefined);
		},

		async forceRefresh({
			signal,
			ifGeneration,
			baseUrl,
			onWarning,
		}: {
			signal?: AbortSignal | undefined;
			ifGeneration?: string;
			baseUrl?: string | undefined;
			onWarning?: OnWarning | undefined;
		} = {}): Promise<AccessToken> {
			const { document, record } = await readRecord(signal, baseUrl);
			// A newer credential than the one that failed is used as is.
			if (
				ifGeneration !== undefined &&
				record.generation !== ifGeneration &&
				!record.refreshInProgress
			) {
				return tokenOf(document, record, signal);
			}
			return sharedRefresh(record.generation, signal, onWarning);
		},

		async beginLogin({
			signal,
			onWarning,
			observedIn,
		}: {
			signal?: AbortSignal | undefined;
			onWarning?: OnWarning | undefined;
			observedIn?: CredentialsDocument | undefined;
		} = {}): Promise<LoginTicket> {
			throwIfAborted(signal);
			if (openLogins.has(id)) {
				throw new LoginInProgressError();
			}
			openLogins.add(id);
			const cancelled = new AbortController();
			let finished = false;
			const finish = () => {
				if (finished) {
					return;
				}
				finished = true;
				openLogins.delete(id);
				cancelled.abort(new AbortError());
				signal?.removeEventListener("abort", finish);
			};
			let observed: { storeId: string; epoch: string | undefined };
			try {
				observed = await store.lockIdentity(
					key,
					async () => {
						// An absent file gets its document now, so the ticket observes a storeId.
						const document =
							observedIn ??
							(await store.read()) ??
							(await store.update((current) => current ?? emptyDocument(), signal));
						const raw = document.records[key];
						const record = raw === undefined ? undefined : parseRecord(raw);
						if (raw !== undefined && !record) {
							throw new CredentialStoreCorruptError(store.path, { key });
						}
						return { storeId: document.storeId, epoch: record?.epoch };
					},
					signal,
				);
				throwIfAborted(signal);
			} catch (error) {
				finish();
				throw error;
			}
			signal?.addEventListener("abort", finish, { once: true });

			const ticket: LoginTicket = Object.freeze({
				async commit(
					tokens: TokenSet,
					{
						resource,
						signal: commitSignal,
					}: { resource?: ReadonlyArray<string>; signal?: AbortSignal } = {},
				): Promise<Credential> {
					if (finished) {
						throw new OAuthConfigError("already-used", "This login ticket is finished");
					}
					const stop = AbortSignal.any(
						commitSignal ? [cancelled.signal, commitSignal] : [cancelled.signal],
					);
					try {
						const secret = loginSecret(tokens);
						const resources = resource === undefined ? undefined : [...resource];
						if (resources?.some((value) => typeof value !== "string" || value === "")) {
							throw optionsError("resource must list non-empty strings");
						}
						// Read only once the tokens and resources are valid, and only once.
						const { expiresAt, scope } = tokens;
						const record: Omit<LiveRecord, "secret"> = {
							identity,
							epoch: newId(),
							tombstone: false,
							generation: newId(),
							refreshInProgress: undefined,
							expiresAt,
							scope,
							resource: resources,
						};
						return await store.lockIdentity(
							key,
							async () => {
								throwIfAborted(stop);
								const writeKey = await store.writeKey(await store.read(), true, stop);
								const stored = await store.withSecret(writeKey, key, record, secret);
								throwIfAborted(stop);
								let discarded = 0;
								// The boundary: once the write starts, it completes.
								await store.update((current) => {
									const raw = current?.records[key];
									const epoch = isJsonObject(raw) ? raw.epoch : undefined;
									if (
										current?.storeId !== observed.storeId ||
										epoch !== observed.epoch ||
										!accepts(current, writeKey)
									) {
										throw new StaleCommitError();
									}
									const next = withFileKey(current, writeKey);
									discarded = next.discarded;
									const written = withRecord(next.document, stored);
									if (!profiles) {
										return written;
									}
									// A login makes its profile the current one, in the write that stores it.
									return withCurrentProfiles(written, {
										...currentProfiles(written, store.path),
										[serverKey(identity)]: identity.profile,
									});
								}, stop);
								if (writeKey.kind === "plaintext") {
									onWarning?.({ code: "plaintext-storage" });
								}
								return redacted(
									{
										identity: { ...identity, apiOrigins: [...identity.apiOrigins] },
										accessToken: secret.accessToken,
										refreshToken: secret.refreshToken,
										expiresAt,
										scope,
										resource: resources,
										tokenType: "Bearer",
										generation: record.generation,
										discarded,
									} satisfies Credential,
									["accessToken", "refreshToken"],
								);
							},
							stop,
						);
					} finally {
						finish();
					}
				},
				cancel: finish,
			});
			return ticket;
		},

		async logout({ signal }: { signal?: AbortSignal } = {}): Promise<LogoutResult> {
			throwIfAborted(signal);
			let captured: { accessToken: string; refreshToken: string | undefined } | undefined;
			const local = await store.lockIdentity(
				key,
				async (): Promise<LogoutResult["local"]> => {
					const document = await store.read();
					const raw = document?.records[key];
					const record = parseRecord(raw);
					// Revoke only this identity's readable tokens; logout still happens, also when
					// the keyring's key can't decrypt them.
					if (document && record?.tombstone === false && !mismatch(record.identity, identity)) {
						captured = await store.reveal(document, key, record, signal).catch(() => undefined);
					}
					throwIfAborted(signal);
					// No login still gets the logged-out record: its new epoch makes stale a login
					// opened before this logout.
					const absent = raw === undefined || record?.tombstone === true;
					try {
						await store.update((current) => {
							const next = withRecord(current ?? emptyDocument(), tombstone(identity));
							if (!profiles) {
								return next;
							}
							// The profile chosen as current falls back to "default" once its login is gone.
							const server = serverKey(identity);
							const chosen = currentProfiles(next, store.path);
							if (chosen[server] !== identity.profile) {
								return next;
							}
							delete chosen[server];
							return withCurrentProfiles(next, chosen);
						}, signal);
						return absent ? "absent" : "deleted";
					} catch (error) {
						if (error instanceof CredentialStoreCorruptError || error instanceof AbortError) {
							throw error;
						}
						return "failed";
					}
				},
				signal,
			);
			if (local === "failed" || !captured) {
				return { local, remote: "skipped" };
			}
			return { local, remote: await revoke(captured, signal) };
		},
	});
	sourceInternals.set(source, {
		storedLogin(document) {
			const { expiresAt, scope } = liveRecord(document).record;
			return { expiresAt, scope };
		},
		get: (document, { signal, baseUrl, onWarning }) =>
			getFrom(document, signal, baseUrl, onWarning),
		forceRefresh: source.forceRefresh,
		beginLogin: source.beginLogin,
	});
	return source;
}
