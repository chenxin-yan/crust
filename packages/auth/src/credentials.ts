import { CrustStoreError, stateDir, withLock } from "@crustjs/store";
import type { StoreFileObject } from "@crustjs/store";
import { strictFile } from "@crustjs/store/file";
import type { LockedFile } from "@crustjs/store/file";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import { seal, unseal } from "./cipher.ts";
import type { SealedSecret } from "./cipher.ts";
import {
	AbortError,
	AuthError,
	CredentialStoreCorruptError,
	LockRecoveryRequiredError,
	LockTimeoutError,
	OAuthConfigError,
	UnsafeStorageError,
} from "./errors.ts";
import { throwIfAborted } from "./http.ts";
import { fileKeys } from "./keyring.ts";
import type { RecordedKey, WriteKey } from "./keyring.ts";
import type { CredentialStore, CredentialStoreOptions, CredentialStoreStatus } from "./types.ts";

// The credentials file: one strict `@crustjs/store` locked file, changed only
// through synchronous `file.update()` callbacks and deleted only by `file.remove()`. Records are
// validated here, one key at a time, and written by an explicit serializer. Only a record's
// tokens are encrypted: its lifecycle fields stay readable without the keyring's key.

/** The document format this version reads and writes. A higher version fails closed. */
const VERSION = 1;

/** The persisted identity a credential is bound to. */
export interface StoredIdentity {
	issuer: string;
	clientId: string;
	profile: string;
	apiOrigins: Array<string>;
}

/** A record's tokens, as a plaintext file stores them and as they are before encryption. */
export interface PlainSecret {
	accessToken: string;
	refreshToken: string | undefined;
}

/** A record's tokens as stored: plaintext, or encrypted under the file's key. */
type StoredSecret = PlainSecret | SealedSecret;

const isSealed = (secret: StoredSecret): secret is SealedSecret => "ciphertext" in secret;

/** Written before a refresh is sent; only a login, logout or proven failure clears it. */
interface RefreshMark {
	generation: string;
	since: string;
}

/** A logged-out credential's record: it keeps only its epoch (and identity). */
export interface TombstoneRecord {
	identity: StoredIdentity | undefined;
	epoch: string;
	tombstone: true;
}

/** A logged-in credential's record. */
export interface LiveRecord {
	identity: StoredIdentity;
	epoch: string;
	tombstone: false;
	generation: string;
	refreshInProgress: RefreshMark | undefined;
	expiresAt: number | undefined;
	scope: string | undefined;
	resource: Array<string> | undefined;
	secret: StoredSecret;
}

/** One credential's lifecycle record. */
export type StoredRecord = TombstoneRecord | LiveRecord;

/** A parsed credentials document. `records` stay raw so one invalid record fails only its key. */
export interface CredentialsDocument {
	storeId: string;
	/** The key the file's encrypted records use; `undefined` while every record is plaintext. */
	key: RecordedKey | undefined;
	records: JsonObject;
	/**
	 * The profiles chosen with `profiles.use()`, by {@link serverKey}, as stored: read and checked
	 * only by {@link currentProfiles}, so a client without profiles keeps it like an unknown key.
	 */
	currentProfile: JsonValue | undefined;
}

/** The keys of the file this module owns; any other key is kept as it is. */
const DOCUMENT_KEYS = ["version", "storeId", "encryption", "records", "currentProfile"] as const;

type RawDocument = Record<(typeof DOCUMENT_KEYS)[number], JsonValue | undefined>;

/** The file's object, typed as what it holds; no file holds none of the keys. */
const rawDocument = (stored: StoreFileObject = {}): RawDocument =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The file has no custom format, so a key's value is JSON.parse output, or undefined for a missing key.
	stored as RawDocument;

/** What token sources need of a {@link CredentialStore}; kept off the public object. */
export interface CredentialStoreInternals {
	readonly path: string;
	/** The document, or `undefined` when there is none. Takes no lock. */
	read(): Promise<CredentialsDocument | undefined>;
	/** `status()` of `document`, a snapshot `read()` returned: asks the keyring, reads no file. */
	statusOf(
		document: CredentialsDocument | undefined,
		signal: AbortSignal | undefined,
	): Promise<CredentialStoreStatus>;
	/**
	 * One locked read-modify-write. `change` runs synchronously inside the document lock and
	 * throws, or returns the document it was given, to write nothing. `signal` is observed only
	 * while waiting for the lock.
	 */
	update(
		change: (document: CredentialsDocument | undefined) => CredentialsDocument,
		signal?: AbortSignal,
	): Promise<CredentialsDocument>;
	/** Runs `fn` holding the identity lock of `key`. */
	lockIdentity<T>(key: string, fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
	/**
	 * The tokens of `record`, the live record of `key` in `document`: decrypted when encrypted,
	 * which needs the file's key in the keyring. Writes nothing.
	 */
	reveal(
		document: CredentialsDocument,
		key: string,
		record: LiveRecord,
		signal: AbortSignal | undefined,
	): Promise<PlainSecret>;
	/**
	 * How a write into `document` stores its secret, picked before the document lock: the file's
	 * key, else the keyring's (created once), else plaintext. Only a `login` replaces a file key
	 * the keyring no longer holds. `signal` is observed until a key write is dispatched. A
	 * plaintext fallback goes to the store's `keyring.onWarning`.
	 */
	writeKey(
		document: CredentialsDocument | undefined,
		login: boolean,
		signal: AbortSignal | undefined,
	): Promise<WriteKey>;
	/** `record` (key `key`) holding `secret`, stored as `writeKey` says. */
	withSecret(
		writeKey: WriteKey,
		key: string,
		record: Omit<LiveRecord, "secret">,
		secret: PlainSecret,
	): Promise<LiveRecord>;
}

const internals = new WeakMap<CredentialStore, CredentialStoreInternals>();

/** The internals of a store from `credentialStore()`; anything else is refused. */
export function credentialStoreInternals(store: CredentialStore): CredentialStoreInternals {
	const found = internals.get(store);
	if (!found) {
		throw new TypeError("Pass a store returned by credentialStore()");
	}
	return found;
}

/** A random lifecycle value: `storeId`, `epoch` or `generation`. */
export const newId = (): string => crypto.randomUUID();

/** base64url SHA-256, for record keys and lock file names: never a secret. */
const hashOf = (value: string): string =>
	process.getBuiltinModule("node:crypto").createHash("sha256").update(value).digest("base64url");

/** The server part of a record key: `hash(issuer, clientId)`. */
export const serverKey = (identity: Pick<StoredIdentity, "issuer" | "clientId">): string =>
	hashOf(`${identity.issuer}\0${identity.clientId}`);

/** The record key of an identity: `<profile>#<hash(issuer, clientId)>`. */
export function recordKey(
	identity: Pick<StoredIdentity, "issuer" | "clientId" | "profile">,
): string {
	return `${identity.profile}#${serverKey(identity)}`;
}

/** A name `createAuth()` accepts for a profile: 1 to 64 letters, digits, `-`, `_` and `.`, not starting with `.` or `-`. */
export const isProfileName = (value: unknown): value is string =>
	typeof value === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(value);

const isString = (value: JsonValue | undefined): value is string =>
	typeof value === "string" && value !== "";
const optional = <T extends JsonValue>(
	value: JsonValue | undefined,
	check: (value: JsonValue) => value is T,
): value is T | undefined => value === undefined || check(value);
const isStringArray = (value: JsonValue | undefined): value is ReadonlyArray<string> =>
	Array.isArray(value) && value.every(isString);

function parseIdentity(value: JsonValue | undefined): StoredIdentity | undefined {
	if (!isJsonObject(value)) {
		return undefined;
	}
	const { issuer, clientId, profile, apiOrigins } = value;
	if (!isString(issuer) || !isString(clientId) || !isString(profile)) {
		return undefined;
	}
	if (!isStringArray(apiOrigins) || apiOrigins.length === 0) {
		return undefined;
	}
	return { issuer, clientId, profile, apiOrigins: [...apiOrigins] };
}

function parseSecret(value: JsonValue | undefined): StoredSecret | undefined {
	if (!isJsonObject(value)) {
		return undefined;
	}
	const { accessToken, refreshToken, iv, ciphertext } = value;
	if (accessToken === undefined && refreshToken === undefined) {
		return isString(iv) && isString(ciphertext) ? { iv, ciphertext } : undefined;
	}
	if (iv !== undefined || ciphertext !== undefined) {
		return undefined;
	}
	return isString(accessToken) && optional(refreshToken, isString)
		? { accessToken, refreshToken }
		: undefined;
}

function parseRefreshMark(value: JsonValue): RefreshMark | undefined {
	if (!isJsonObject(value)) {
		return undefined;
	}
	const { generation, since } = value;
	return isString(generation) && isString(since) ? { generation, since } : undefined;
}

/** A record, or `undefined` when it is invalid. */
export function parseRecord(value: JsonValue | undefined): StoredRecord | undefined {
	if (!isJsonObject(value) || !isString(value.epoch)) {
		return undefined;
	}
	const { epoch } = value;
	const identity = value.identity === undefined ? undefined : parseIdentity(value.identity);
	if (value.identity !== undefined && identity === undefined) {
		return undefined;
	}
	if (value.tombstone === true) {
		return { identity, epoch, tombstone: true };
	}
	const { generation, refreshInProgress, expiresAt, scope, resource, tokenType } = value;
	const secret = parseSecret(value.secret);
	const mark = refreshInProgress === undefined ? undefined : parseRefreshMark(refreshInProgress);
	const valid =
		identity !== undefined &&
		value.tombstone === undefined &&
		isString(generation) &&
		tokenType === "Bearer" &&
		(refreshInProgress === undefined || mark !== undefined) &&
		optional(expiresAt, (v): v is number => typeof v === "number" && Number.isFinite(v)) &&
		optional(scope, (v): v is string => typeof v === "string") &&
		optional(resource, isStringArray) &&
		secret !== undefined;
	if (!valid) {
		return undefined;
	}
	return {
		identity,
		epoch,
		tombstone: false,
		generation,
		refreshInProgress: mark,
		expiresAt,
		scope,
		resource: resource && [...resource],
		secret,
	};
}

/** The explicit serializer of a record: only known fields, never a live object. */
export function serializeRecord(record: StoredRecord): JsonObject {
	const { identity, epoch } = record;
	const persisted: JsonObject = { epoch };
	if (identity) {
		persisted.identity = { ...identity, apiOrigins: [...identity.apiOrigins] };
	}
	if (record.tombstone) {
		return { ...persisted, tombstone: true };
	}
	persisted.generation = record.generation;
	persisted.tokenType = "Bearer";
	if (record.refreshInProgress) {
		persisted.refreshInProgress = { ...record.refreshInProgress };
	}
	if (record.expiresAt !== undefined) {
		persisted.expiresAt = record.expiresAt;
	}
	if (record.scope !== undefined) {
		persisted.scope = record.scope;
	}
	if (record.resource !== undefined) {
		persisted.resource = [...record.resource];
	}
	const { secret } = record;
	persisted.secret = isSealed(secret)
		? { iv: secret.iv, ciphertext: secret.ciphertext }
		: secret.refreshToken === undefined
			? { accessToken: secret.accessToken }
			: { accessToken: secret.accessToken, refreshToken: secret.refreshToken };
	return persisted;
}

/** A tombstone with a fresh epoch: the secret, generation and refresh mark are dropped. */
export function tombstone(identity: StoredIdentity | undefined): TombstoneRecord {
	return { identity, epoch: newId(), tombstone: true };
}

/** Whether `document` may take a secret stored as `writeKey` says: a commit's key check. */
export function accepts(document: CredentialsDocument, writeKey: WriteKey): boolean {
	if (writeKey.kind === "plaintext") {
		return document.key === undefined;
	}
	if (writeKey.replaces !== undefined) {
		return document.key?.id === writeKey.replaces;
	}
	return document.key === undefined || document.key.id === writeKey.fileKey.keyId;
}

/** A document that records a write's key, and how many logins recording it logged out. */
interface FileKeyChange {
	document: CredentialsDocument;
	discarded: number;
}

/**
 * `document` recording `writeKey`'s key. A login replacing the file's key logs out every record
 * encrypted under the old one, in every profile, and counts them as `discarded`.
 */
export function withFileKey(document: CredentialsDocument, writeKey: WriteKey): FileKeyChange {
	if (writeKey.kind === "plaintext") {
		return { document, discarded: 0 };
	}
	const { keyId, keyring } = writeKey.fileKey;
	// The backend that wrote the key; one that reaches the same entry (macOS) does not change it.
	const recorded = document.key?.id === keyId ? document.key : { id: keyId, keyring };
	if (writeKey.replaces === undefined) {
		return { document: { ...document, key: recorded }, discarded: 0 };
	}
	let discarded = 0;
	const records = Object.fromEntries(
		Object.entries(document.records).map(([key, raw]) => {
			const record = parseRecord(raw);
			if (!record || record.tombstone || !isSealed(record.secret)) {
				return [key, raw];
			}
			discarded += 1;
			return [key, serializeRecord(tombstone(record.identity))];
		}),
	);
	return { document: { ...document, key: recorded, records }, discarded };
}

/** The document in `raw`, or `undefined` when the file has none of its fields. */
function parseDocument(raw: RawDocument, path: string): CredentialsDocument | undefined {
	const { version, storeId, encryption, records } = raw;
	if (
		version === undefined &&
		storeId === undefined &&
		encryption === undefined &&
		records === undefined
	) {
		return undefined;
	}
	return checkDocument(raw, path);
}

/** The document in `raw`; anything else fails closed. */
function checkDocument(raw: RawDocument, path: string): CredentialsDocument {
	const { version, storeId, encryption, records, currentProfile } = raw;
	if (typeof version === "number" && version > VERSION) {
		throw new CredentialStoreCorruptError(path, { newerVersion: true });
	}
	const keyId =
		isJsonObject(encryption) && encryption.kind === "aes-256-gcm" && isString(encryption.keyId)
			? encryption.keyId
			: undefined;
	const keyring = isJsonObject(encryption) ? encryption.keyring : undefined;
	if (
		version !== VERSION ||
		!isString(storeId) ||
		!isJsonObject(encryption) ||
		(encryption.kind !== "plaintext" && keyId === undefined) ||
		(keyring !== undefined && keyring !== "bun-secrets" && keyring !== "napi-keyring") ||
		(keyId === undefined) !== (keyring === undefined) ||
		!isJsonObject(records)
	) {
		throw new CredentialStoreCorruptError(path);
	}
	return {
		storeId,
		key: keyId === undefined || keyring === undefined ? undefined : { id: keyId, keyring },
		records: { ...records },
		currentProfile,
	};
}

function serializeDocument(document: CredentialsDocument): RawDocument {
	return {
		version: VERSION,
		storeId: document.storeId,
		encryption:
			document.key === undefined
				? { kind: "plaintext" }
				: { kind: "aes-256-gcm", keyId: document.key.id, keyring: document.key.keyring },
		records: document.records,
		currentProfile: document.currentProfile,
	};
}

/** A new, empty document with a fresh `storeId`. */
export const emptyDocument = (): CredentialsDocument => ({
	storeId: newId(),
	key: undefined,
	records: {},
	currentProfile: undefined,
});

/**
 * The profiles chosen with `profiles.use()` in `document`, by {@link serverKey}. A field that is
 * not an object of profile names fails closed.
 */
export function currentProfiles(
	document: CredentialsDocument | undefined,
	path: string,
): Record<string, string> {
	const stored = document?.currentProfile;
	if (stored === undefined) {
		return {};
	}
	if (!isJsonObject(stored)) {
		throw new CredentialStoreCorruptError(path);
	}
	return Object.fromEntries(
		Object.entries(stored).map(([server, profile]) => {
			if (!isProfileName(profile)) {
				throw new CredentialStoreCorruptError(path);
			}
			return [server, profile];
		}),
	);
}

/** `document` with `chosen` as its profile choices; none removes the field. */
export const withCurrentProfiles = (
	document: CredentialsDocument,
	chosen: Record<string, string>,
): CredentialsDocument => ({
	...document,
	currentProfile: Object.keys(chosen).length === 0 ? undefined : chosen,
});

/** The AAD of a record's secret: it binds the ciphertext to its file, record and generation. */
function aadOf(
	app: string,
	key: string,
	record: Pick<LiveRecord, "identity" | "generation">,
): Array<string> {
	const { issuer, clientId, profile, apiOrigins } = record.identity;
	return [
		String(VERSION),
		app,
		key,
		issuer,
		clientId,
		profile,
		...apiOrigins.toSorted(),
		record.generation,
	];
}

/**
 * Throws the auth error a store or lock error means. A store error is never forwarded with
 * its cause: a parse error can quote the file.
 */
function throwStorageError(error: unknown, path: string, signal: AbortSignal | undefined): never {
	if (error instanceof AuthError) {
		throw error;
	}
	if (signal?.aborted && error === signal.reason) {
		throw new AbortError();
	}
	if (!(error instanceof CrustStoreError)) {
		throw error;
	}
	if (error.is("VALIDATION")) {
		// The issues name top-level keys: only a key this module does not own is the file's to fix.
		const keys = error.details.issues.map((issue) => issue.path);
		throw new CredentialStoreCorruptError(
			path,
			keys.some((key) => DOCUMENT_KEYS.some((owned) => owned === key))
				? {}
				: { unwritableKeys: keys },
		);
	}
	if (error.is("PARSE")) {
		throw new CredentialStoreCorruptError(path);
	}
	if (error.is("PATH") && error.details.reason !== undefined) {
		throw new UnsafeStorageError(error.details.path);
	}
	if (error.is("LOCK")) {
		const { path: lockPath, verdict, owner, manualStep } = error.details;
		const recorded = owner && {
			ownerId: owner.ownerId,
			pid: owner.pid,
			host: owner.host,
			platform: owner.platform,
			createdAt: owner.createdAt,
		};
		// A `.recover` file left past the deadline needs the manual step, whoever wrote it.
		throw verdict === "alive" && !lockPath.endsWith(".recover")
			? new LockTimeoutError(lockPath, recorded, manualStep)
			: new LockRecoveryRequiredError(lockPath, recorded, manualStep);
	}
	throw error;
}

/** Throws unless `keyring` is a valid `keyring` option of {@link credentialStore}. */
export function checkKeyring(keyring: CredentialStoreOptions["keyring"]): void {
	if (
		keyring !== undefined &&
		(typeof keyring !== "object" ||
			keyring === null ||
			Array.isArray(keyring) ||
			(keyring.strict !== undefined && typeof keyring.strict !== "boolean") ||
			(keyring.onWarning !== undefined && typeof keyring.onWarning !== "function"))
	) {
		throw new OAuthConfigError(
			"invalid-option",
			"keyring must be an object; its strict must be a boolean and its onWarning a function",
		);
	}
}

/**
 * The private credentials file of an app: `credentials.json` in the app's state
 * directory, never a symbolic link. On POSIX the file is `0600`; new directories use `0700`.
 * Set `keyring: { strict: true }` to refuse plaintext token writes. Existing plaintext tokens
 * remain readable.
 * Creating the store does no I/O; the file is read when a token source first needs it.
 */
export function credentialStore(options: CredentialStoreOptions): CredentialStore {
	const { keyring } = options;
	checkKeyring(keyring);
	const pathModule = process.getBuiltinModule("node:path");
	const name = options.name ?? "credentials";
	const dir = stateDir(options.app);
	let file: LockedFile;
	try {
		file = strictFile({ dirPath: dir, name, timeoutMs: options.lockTimeoutMs });
	} catch (error) {
		if (!(error instanceof CrustStoreError && error.is("DEFINITION"))) {
			throw error;
		}
		throw new OAuthConfigError(
			"invalid-option",
			`lockTimeoutMs must be a finite number of milliseconds, at least 0: got ${String(options.lockTimeoutMs)}`,
		);
	}
	const path = file.filePath;

	const read = async () => {
		try {
			return parseDocument(rawDocument(await file.read()), path);
		} catch (error) {
			return throwStorageError(error, path, undefined);
		}
	};

	const update: CredentialStoreInternals["update"] = async (change, signal) => {
		throwIfAborted(signal);
		// What `change` settled on, whether or not it was written.
		let result!: CredentialsDocument;
		try {
			await file.update(
				(stored) => {
					const raw = rawDocument(stored);
					const document = parseDocument(raw, path);
					const next = change(document);
					if (document !== undefined && next === document) {
						result = document;
						return undefined;
					}
					// A file without the credentials fields keeps `currentProfile` as one of its own keys.
					const serialized = serializeDocument(
						document === undefined && next.currentProfile === undefined
							? { ...next, currentProfile: raw.currentProfile }
							: next,
					);
					result = checkDocument(serialized, path);
					return { ...stored, ...serialized };
				},
				{ signal },
			);
		} catch (error) {
			return throwStorageError(error, path, signal);
		}
		return result;
	};

	const lockIdentity: CredentialStoreInternals["lockIdentity"] = async (key, fn, signal) => {
		throwIfAborted(signal);
		try {
			return await withLock(pathModule.join(dir, `${name}.${hashOf(key)}`), fn, {
				signal,
				timeoutMs: options.lockTimeoutMs,
			});
		} catch (error) {
			return throwStorageError(error, path, signal);
		}
	};

	// App-wide: every credentials file of the app shares the keyring's one key.
	const keys = fileKeys(options.app, keyring, async (fn, signal) => {
		try {
			await withLock(pathModule.join(dir, "key-init"), fn, {
				signal,
				timeoutMs: options.lockTimeoutMs,
			});
		} catch (error) {
			throwStorageError(error, path, signal);
		}
	});

	const reveal: CredentialStoreInternals["reveal"] = async (document, key, record, signal) => {
		const { secret } = record;
		if (!isSealed(secret)) {
			return secret;
		}
		if (document.key === undefined) {
			throw new CredentialStoreCorruptError(path, { key });
		}
		const { key: cryptoKey } = await keys.forFile(document.key, signal);
		let plain: StoredSecret | undefined;
		try {
			plain = parseSecret(
				parseJsonText(await unseal(cryptoKey, secret, aadOf(options.app, key, record))),
			);
		} catch {
			// Tampered, or moved from another record, key or generation.
			throw new CredentialStoreCorruptError(path, { key });
		}
		if (!plain || isSealed(plain)) {
			throw new CredentialStoreCorruptError(path, { key });
		}
		return plain;
	};

	const withSecret: CredentialStoreInternals["withSecret"] = async (
		writeKey,
		key,
		record,
		secret,
	) => {
		if (writeKey.kind === "plaintext") {
			return { ...record, secret };
		}
		const plaintext = JSON.stringify(secret);
		const sealed = await seal(writeKey.fileKey.key, plaintext, aadOf(options.app, key, record));
		return { ...record, secret: sealed };
	};

	const statusOf: CredentialStoreInternals["statusOf"] = async (document, signal) => {
		const plaintextRecords = Object.values(document?.records ?? {}).filter((raw) => {
			const record = parseRecord(raw);
			return record?.tombstone === false && !isSealed(record.secret);
		}).length;
		const { kind, keyReadable } = await keys.status(document?.key, signal);
		return {
			kind,
			encryption: document?.key === undefined ? "plaintext" : "aes-256-gcm",
			keyReadable,
			plaintextRecords,
		};
	};

	const credentials: CredentialStore = Object.freeze({
		path,
		async status({ signal }: { signal?: AbortSignal } = {}): Promise<CredentialStoreStatus> {
			throwIfAborted(signal);
			return statusOf(await read(), signal);
		},
		async resetCredentials({ key, signal }: { key?: string; signal?: AbortSignal } = {}) {
			throwIfAborted(signal);
			if (key === undefined) {
				try {
					await file.remove({ signal });
				} catch (error) {
					throwStorageError(error, path, signal);
				}
				return;
			}
			// One key: a tombstone with a fresh epoch, so that key's open logins become stale.
			await lockIdentity(
				key,
				async () => {
					throwIfAborted(signal);
					await update((document) => {
						const current = document ?? emptyDocument();
						const raw = current.records[key];
						const identity = parseIdentity(isJsonObject(raw) ? raw.identity : undefined);
						return {
							...current,
							records: { ...current.records, [key]: serializeRecord(tombstone(identity)) },
						};
					}, signal);
				},
				signal,
			);
		},
	});
	internals.set(credentials, {
		path,
		read,
		statusOf,
		update,
		lockIdentity,
		reveal,
		writeKey: (document, login, signal) => keys.forWrite(document?.key, login, signal),
		withSecret,
	});
	return credentials;
}
