// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — lockedFile: a whole file its caller reads, changes and removes under a lock
// ────────────────────────────────────────────────────────────────────────────

import { isPlainObject } from "@crustjs/utils/json";

import { CrustStoreError } from "./errors.ts";
import { resolveStorePath } from "./path.ts";
import { readJson, writeDocument } from "./persistence.ts";
import type { WriteJsonOptions } from "./persistence.ts";
import { storeLock } from "./store-lock.ts";
import type { StoreLock, StoreLockRuntime } from "./store-lock.ts";
import { jsonInstabilityIssues, validationError } from "./store.ts";
import type { StoreFileObject, StoreFormat, StoreMutationOptions } from "./types.ts";

/** Options for {@link lockedFile}: the file as {@link createStore} names it, and its lock. */
export interface LockedFileOptions {
	/** Absolute directory path, as {@link createStore}'s `dirPath`. */
	dirPath: string;
	/** The file's name without its extension, as {@link createStore}'s `name`. */
	name: string;
	/** The file's format. @default JSON, in `<name>.json` */
	format?: StoreFormat | undefined;
	/** {@link fileLock} or {@link strictLock}. */
	lock: StoreLock;
}

/** A file whose whole object its caller owns, from {@link lockedFile}. */
export interface LockedFile {
	/** Absolute path of the file, resolved from `dirPath` and `name`. */
	readonly filePath: string;
	/**
	 * The file's object as its format parsed it, or `undefined` when there is no file. Takes no
	 * lock; a strict lock's directory, link and file checks run first.
	 */
	read(): Promise<StoreFileObject | undefined>;
	/**
	 * Sets `keys` in the file, where `undefined` removes a key, and keeps its other keys as they
	 * are, in their order. Reach for it when you know the keys to set without reading the file;
	 * use `update` to decide from what the file holds. Queued and locked as `update`; setting no
	 * key that changes the file writes nothing.
	 *
	 * @throws {CrustStoreError} `VALIDATION` when `keys` is not a plain object, a value does not
	 *   survive a JSON round trip, or the file would be over 16 MiB. Nothing is written.
	 */
	patch(keys: StoreFileObject, options?: StoreMutationOptions): Promise<void>;
	/**
	 * One read, decide and replace, after the file's earlier mutations in the process and holding
	 * its lock. `next` gets the file's object, `undefined` when there is no file, and returns the
	 * whole next document, or `undefined` to write nothing. A key `next` leaves out is removed;
	 * a key whose value is the same (`Object.is`) as the file's is written back as the file held
	 * it, and the file's keys keep their order. `next` must not be async, and must not change
	 * `current` or anything in it. Returning the file's own values writes nothing.
	 *
	 * @throws {CrustStoreError} `VALIDATION` when `next` returns anything but a plain object or
	 *   `undefined`, a value that does not survive a JSON round trip, or the file would be over
	 *   16 MiB. Nothing is written.
	 */
	update(
		next: (current: StoreFileObject | undefined) => StoreFileObject | undefined,
		options?: StoreMutationOptions,
	): Promise<void>;
	/** Removes the file, queued and locked as `update`. No file is not an error. */
	remove(options?: StoreMutationOptions): Promise<void>;
}

/**
 * A file its caller keeps whole, for a document {@link createStore}'s fields do not describe.
 * It is named, locked and written as a store's file is; what the object holds is the caller's
 * to check.
 *
 * @throws {CrustStoreError} `PATH` if `dirPath`, `name` or `format.extension` is invalid, as for
 *   {@link createStore}; `DEFINITION` if `lock` is not a lock of this package.
 */
export function lockedFile(options: LockedFileOptions): LockedFile {
	const { format } = options;
	// Past the types, as a JavaScript caller or a second copy of the package may pass anything.
	const lock: StoreLockRuntime | undefined = (options.lock as StoreLock | undefined)?.[storeLock];
	if (lock === undefined) {
		throw new CrustStoreError(
			"DEFINITION",
			'"lock" must be a fileLock() or strictLock() from the same copy of @crustjs/store as lockedFile',
		);
	}
	const filePath = resolveStorePath(options.dirPath, options.name, format?.extension);
	const modes: WriteJsonOptions = lock.private
		? { fileMode: 0o600, directoryMode: 0o700, keepOwner: false }
		: {};
	/** One read, decide and replace under the lock, writing only when a key changes. */
	const change = (
		operation: "patch" | "update",
		decide: (current: StoreFileObject | undefined) => StoreFileObject | undefined,
		{ signal }: StoreMutationOptions = {},
	) =>
		lock.write(
			filePath,
			modes.directoryMode,
			async () => {
				const current = await readJson(filePath, format, lock.checkFile);
				// Past the types, as a JavaScript caller or an async callback may give anything.
				const decided: unknown = decide(current);
				if (decided === undefined) {
					return;
				}
				if (!isPlainObject(decided)) {
					// Refused, not awaited: a promise's own rejection would otherwise go unhandled.
					void Promise.resolve(decided).catch(() => {});
					throw validationError(filePath, operation, [
						{
							path: "",
							message: `the ${operation === "patch" ? "keys" : "next document"} must be a plain object`,
						},
					]);
				}
				// Each value read once, so the values checked are the values written.
				const next: StoreFileObject = { ...decided };
				const held = (key: string) =>
					current !== undefined && Object.hasOwn(current, key) ? current[key] : undefined;
				const changes = [
					...Object.entries(next).filter(([key, value]) => !Object.is(held(key), value)),
					...Object.keys(current ?? {})
						.filter((key) => !Object.hasOwn(next, key))
						.map((key): [string, undefined] => [key, undefined]),
				];
				if (changes.length === 0) {
					return;
				}
				const changed: StoreFileObject = Object.fromEntries(changes);
				// The file's keys in their order, each unchanged one as the format parsed it.
				const document = Object.fromEntries(
					Object.entries({ ...current, ...changed }).filter(
						([key, value]) => value !== undefined || !Object.hasOwn(changed, key),
					),
				);
				// JSON reads back what it wrote only for JSON values. Another format's own values,
				// such as a date, are its to write: only the keys changed are checked.
				const issues = jsonInstabilityIssues(format === undefined ? document : changed);
				if (issues.length > 0) {
					throw validationError(filePath, operation, issues);
				}
				await writeDocument(filePath, document, operation, format, modes);
			},
			signal,
		);
	return {
		filePath,
		async read() {
			await lock.beforeRead?.(filePath);
			return readJson(filePath, format, lock.checkFile);
		},
		patch: (keys, mutation) =>
			change(
				"patch",
				(current) =>
					isPlainObject(keys)
						? // A key set to undefined is left out, so removed even where the file holds undefined.
							Object.fromEntries(
								Object.entries({ ...current, ...keys }).filter(
									([key, value]) => value !== undefined || !Object.hasOwn(keys, key),
								),
							)
						: keys,
				mutation,
			),
		update: (next, mutation) => change("update", next, mutation),
		remove: ({ signal }: StoreMutationOptions = {}) => lock.remove(filePath, signal),
	};
}
