// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — lockedFile: a whole file its caller reads, patches and removes under a lock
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
	 * One read, decide and replace, after the file's earlier mutations in the process and holding
	 * its lock. `change` gets the file's object, `undefined` when there is no file, and returns the
	 * keys to set, where `undefined` removes a key, or `undefined` to write nothing. It must not
	 * be async, and must not change `current` or anything in it: the file's other keys are written
	 * back from it, as they are, in their order.
	 *
	 * @throws {CrustStoreError} `VALIDATION` when `change` returns anything but a plain object or
	 *   `undefined`, a value that does not survive a JSON round trip, or a file over 16 MiB.
	 *   Nothing is written.
	 */
	patch(
		change: (current: StoreFileObject | undefined) => StoreFileObject | undefined,
		options?: StoreMutationOptions,
	): Promise<void>;
	/** Removes the file, queued and locked as a `patch`. No file is not an error. */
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
	return {
		filePath,
		async read() {
			await lock.beforeRead?.(filePath);
			return readJson(filePath, format, lock.checkFile);
		},
		patch(change, { signal }: StoreMutationOptions = {}) {
			return lock.write(
				filePath,
				modes.directoryMode,
				async () => {
					const current = await readJson(filePath, format, lock.checkFile);
					const changed: unknown = change(current);
					if (changed === undefined) {
						return;
					}
					if (!isPlainObject(changed)) {
						// Refused, not awaited: a promise's own rejection would otherwise go unhandled.
						void Promise.resolve(changed).catch(() => {});
						throw validationError(filePath, "patch", [
							{ path: "", message: "the change must be an object of keys, or undefined" },
						]);
					}
					// Each value read once, so the values checked are the values written.
					const set: StoreFileObject = { ...changed };
					const next = Object.fromEntries(
						Object.entries({ ...current, ...set }).filter(
							([key, value]) => value !== undefined || !Object.hasOwn(set, key),
						),
					);
					// JSON reads back what it wrote only for JSON values. Another format's own values,
					// such as a date, are its to write: only the keys being set are checked.
					const issues = jsonInstabilityIssues(format === undefined ? next : set);
					if (issues.length > 0) {
						throw validationError(filePath, "patch", issues);
					}
					await writeDocument(filePath, next, "patch", format, modes);
				},
				signal,
			);
		},
		remove: ({ signal }: StoreMutationOptions = {}) => lock.remove(filePath, signal),
	};
}
