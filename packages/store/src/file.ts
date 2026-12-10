// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store/file — lockedFile and strictFile: a whole file its caller reads, changes and
// removes under a lock
// ────────────────────────────────────────────────────────────────────────────

import { isPlainObject } from "@crustjs/utils/json";

import { advisoryRuntime, strictRuntime } from "./file-lock.ts";
import type { LockOptions } from "./lock.ts";
import { resolveStorePath } from "./path.ts";
import { readJson, writeDocument } from "./persistence.ts";
import type { WriteJsonOptions } from "./persistence.ts";
import type { FileLockRuntime } from "./store-lock.ts";
import { isDeepStrictEqual, jsonInstabilityIssues, validationError } from "./store.ts";
import type { StoreFileObject, StoreFormat, StoreMutationOptions } from "./types.ts";

/** Options for {@link lockedFile}: the file, named as `createStore` names it. */
export interface LockedFileOptions {
	/** Absolute directory path, as `createStore`'s `dirPath`. */
	dirPath: string;
	/** The file's name without its extension, as `createStore`'s `name`. */
	name: string;
	/** The file's format. @default JSON, in `<name>.json` */
	format?: StoreFormat | undefined;
	/**
	 * Not an option: the factory is the lock, {@link strictFile} for a strict one. Refuses a
	 * `createStore` lock in an options object, which would otherwise be ignored.
	 */
	lock?: never;
}

/** Options for {@link strictFile}: the file, and how long a change waits for its lock. */
export interface StrictFileOptions extends LockedFileOptions, Pick<LockOptions, "timeoutMs"> {}

/** A file whose whole object its caller owns, from {@link lockedFile} or {@link strictFile}. */
export interface LockedFile {
	/** Absolute path of the file, resolved from `dirPath` and `name`. */
	readonly filePath: string;
	/**
	 * The file's object as its format parsed it, or `undefined` when there is no file. Takes no
	 * lock; a {@link strictFile}'s directory, link and file checks run first.
	 */
	read(): Promise<StoreFileObject | undefined>;
	/**
	 * Sets `keys` in the file, where `undefined` removes a key, and keeps its other keys as they
	 * are, in their order. Reach for it when you know the keys to set without reading the file;
	 * use `update` to decide from what the file holds. Queued and locked as `update`; setting only
	 * values the file holds writes nothing, compared as `update` compares them.
	 *
	 * @throws {CrustStoreError} `VALIDATION` when `keys` is not a plain object, one of its values
	 *   or, for JSON, any value of the file does not survive a JSON round trip, or the file would be
	 *   over 16 MiB. Nothing is written.
	 */
	patch(keys: StoreFileObject, options?: StoreMutationOptions): Promise<void>;
	/**
	 * One read, decide and replace, after the file's earlier mutations in the process and holding
	 * its lock. `next` gets the file's object, `undefined` when there is no file, and returns the
	 * whole next document, or `undefined` to write nothing. Its keys are written as it holds them,
	 * an `undefined` one included, which JSON leaves out; a key it leaves out is removed. The
	 * file's keys keep their order, and new keys follow. `next` must not be async, and must not
	 * change `current` or anything in it. Returning the file's own values writes nothing: equal as
	 * JSON values for JSON, the same values (`Object.is`) for a format. Where there is no file,
	 * what `next` returns is written, even `{}`.
	 *
	 * @throws {CrustStoreError} `VALIDATION` when `next` returns anything but a plain object or
	 *   `undefined`, a value it changes or, for JSON, any value of the file does not survive a JSON
	 *   round trip, or the file would be over 16 MiB. Nothing is written.
	 */
	update(
		next: (current: StoreFileObject | undefined) => StoreFileObject | undefined,
		options?: StoreMutationOptions,
	): Promise<void>;
	/** Removes the file, queued and locked as `update`. No file is not an error. */
	remove(options?: StoreMutationOptions): Promise<void>;
}

/**
 * A file its caller keeps whole, for a package that owns the file's whole format. It is named and
 * written as `createStore` names and writes a file, and changed under the advisory lock of the
 * store's `fileLock()`; what the object holds is the caller's to check.
 *
 * @throws {CrustStoreError} `PATH` if `dirPath`, `name` or `format.extension` is invalid, as for
 *   `createStore`.
 */
export function lockedFile(options: LockedFileOptions): LockedFile {
	return openFile(options, advisoryRuntime());
}

/**
 * {@link lockedFile} for a file that must not lose an update and must stay private, such as
 * credentials: changed under the strict lock of the store's `strictLock()`, with the same rules
 * for the file and its directory. A change waits for the lock up to `timeoutMs` (40000 by
 * default), then fails with `LOCK`.
 *
 * @throws {CrustStoreError} `PATH` as for {@link lockedFile}; `DEFINITION` if `timeoutMs` is not
 *   a finite number of at least 0.
 */
export function strictFile(options: StrictFileOptions): LockedFile {
	return openFile(options, strictRuntime(options.timeoutMs));
}

function openFile(options: LockedFileOptions, lock: FileLockRuntime): LockedFile {
	const { format } = options;
	const filePath = resolveStorePath(options.dirPath, options.name, format?.extension);
	const modes: WriteJsonOptions = lock.private
		? { fileMode: 0o600, directoryMode: 0o700, keepOwner: false }
		: {};
	// JSON's values are plain data, equal when their content is; a format's own values have no
	// equality the store can know.
	const isSame = format === undefined ? isDeepStrictEqual : Object.is;
	const notPlainObject = (operation: "patch" | "update", what: string) =>
		validationError(filePath, operation, [{ path: "", message: `${what} must be a plain object` }]);
	/**
	 * One read, decide and replace under the lock. `decide` gets one copy of the file's object, so
	 * each value the format parsed is read once, and returns the document to write with the values
	 * a format other than JSON has checked, or `undefined` to write nothing.
	 */
	const replace = (
		operation: "patch" | "update",
		decide: (
			current: StoreFileObject | undefined,
		) => { document: StoreFileObject; checked: StoreFileObject } | undefined,
		signal: AbortSignal | undefined,
	) =>
		lock.write(
			filePath,
			modes.directoryMode,
			async () => {
				const parsed = await readJson(filePath, format, lock.checkFile);
				const decided = decide(parsed === undefined ? undefined : { ...parsed });
				if (decided === undefined) {
					return;
				}
				// JSON reads back what it wrote only for JSON values. Another format's own values,
				// such as a date, are its to write: only the values the caller gave are checked.
				const issues = jsonInstabilityIssues(
					format === undefined ? decided.document : decided.checked,
				);
				if (issues.length > 0) {
					throw validationError(filePath, operation, issues);
				}
				await writeDocument(filePath, decided.document, operation, format, modes);
			},
			signal,
		);
	return {
		filePath,
		async read() {
			await lock.beforeRead?.(filePath);
			return readJson(filePath, format, lock.checkFile);
		},
		patch(keys, { signal }: StoreMutationOptions = {}) {
			// Past the types, as a JavaScript caller may pass anything.
			if (!isPlainObject(keys)) {
				// Refused, not awaited: a promise's own rejection would otherwise go unhandled.
				void Promise.resolve(keys).catch(() => {});
				return Promise.reject(notPlainObject("patch", "the keys"));
			}
			// Each value read once, so the values checked are the values written.
			const set: StoreFileObject = { ...keys };
			const issues = jsonInstabilityIssues(set);
			if (issues.length > 0) {
				return Promise.reject(validationError(filePath, "patch", issues));
			}
			return replace(
				"patch",
				(current = {}) => {
					const unchanged = Object.entries(set).every(([key, value]) =>
						value === undefined
							? !Object.hasOwn(current, key)
							: Object.hasOwn(current, key) && isSame(current[key], value),
					);
					if (unchanged) {
						return undefined;
					}
					const document = Object.fromEntries(
						Object.entries({ ...current, ...set }).filter(
							([key, value]) => value !== undefined || !Object.hasOwn(set, key),
						),
					);
					return { document, checked: {} };
				},
				signal,
			);
		},
		update: (next, { signal }: StoreMutationOptions = {}) =>
			replace(
				"update",
				(current) => {
					// Past the types, as a JavaScript caller or an async callback may give anything.
					const decided: unknown = next(current);
					if (decided === undefined) {
						return undefined;
					}
					if (!isPlainObject(decided)) {
						// Refused, not awaited: a promise's own rejection would otherwise go unhandled.
						void Promise.resolve(decided).catch(() => {});
						throw notPlainObject("update", "the next document");
					}
					// Each value read once, so the values checked are the values written.
					const returned: StoreFileObject = { ...decided };
					const held = current ?? {};
					const changed = Object.fromEntries(
						Object.entries(returned).filter(
							([key, value]) => !Object.hasOwn(held, key) || !isSame(held[key], value),
						),
					);
					if (
						current !== undefined &&
						Object.keys(changed).length === 0 &&
						Object.keys(held).every((key) => Object.hasOwn(returned, key))
					) {
						return undefined;
					}
					// The file's keys it keeps in their order, then the new ones.
					const document = Object.fromEntries(
						Object.entries({ ...held, ...returned }).filter(([key]) =>
							Object.hasOwn(returned, key),
						),
					);
					return { document, checked: changed };
				},
				signal,
			),
		remove: ({ signal }: StoreMutationOptions = {}) => lock.remove(filePath, signal),
	};
}
