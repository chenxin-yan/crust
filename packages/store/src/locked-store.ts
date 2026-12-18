import { CrustStoreError } from "./errors.ts";
import { advisoryRuntime, strictRuntime } from "./file-lock.ts";
import type { LockOptions } from "./lock.ts";
import { inFileOrder, withUnknownKeys } from "./merge.ts";
import { storeLock } from "./store-lock.ts";
import type { FileLockRuntime, LockedMutations, StoreCore, StoreLock } from "./store-lock.ts";
import type { StoreFileObject, StoreMutationOptions } from "./types.ts";

/** A store's lock value: `runtime`, with the typed store's mutations over its `write` and `remove`. */
function storeLockOf(runtime: FileLockRuntime): StoreLock {
	return {
		[storeLock]: {
			...runtime,
			mutations: (core) => lockedMutations(core, runtime.write, runtime.remove),
		},
	};
}

/** The mutations of a store with a lock, over the lock's queued `write` and `remove`. */
function lockedMutations<Config>(
	core: StoreCore<Config>,
	write: FileLockRuntime["write"],
	remove: FileLockRuntime["remove"],
): LockedMutations<Config> {
	const { filePath, fields, pruneUnknown } = core;

	function mutate<T>(task: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
		return write(filePath, core.directoryMode, task, signal);
	}

	/** Replaces the file with `config`, keeping the order and the unknown keys of `persisted`. */
	function persist(
		config: Readonly<Partial<Config>>,
		operation: "write" | "update" | "patch",
		persisted: StoreFileObject | undefined,
	): Promise<Config> {
		return core.persist(config, operation, pruneUnknown, (normalized) =>
			inFileOrder(
				pruneUnknown ? normalized : withUnknownKeys(normalized, persisted, fields),
				persisted,
			),
		);
	}

	return {
		write(config, { signal }: StoreMutationOptions = {}) {
			return mutate(async () => {
				// write() replaces a corrupt file, which leaves no unknown keys to keep.
				const persisted = pruneUnknown
					? undefined
					: await core.readPersisted().catch((error: unknown) => {
							if (error instanceof CrustStoreError && error.is("PARSE")) {
								return undefined;
							}
							throw error;
						});
				return persist(config, "write", persisted);
			}, signal);
		},
		update(updater, { signal }: StoreMutationOptions = {}) {
			return mutate(async () => {
				const persisted = await core.readPersisted();
				const { config: current } = await core.validate(core.toDocument(persisted), "read");
				return persist(updater(current), "update", persisted);
			}, signal);
		},
		patch(partial, { signal }: StoreMutationOptions = {}) {
			return mutate(async () => {
				const persisted = await core.readPersisted();
				return persist({ ...core.toDocument(persisted), ...partial }, "patch", persisted);
			}, signal);
		},
		reset: ({ signal }: StoreMutationOptions = {}) => remove(filePath, signal),
	};
}

/**
 * Serialize mutations across processes. Only a provably dead owner can lose its lock.
 * After 40 seconds a waiter fails with `LOCK`. Use {@link strictLock} for private files.
 */
export function fileLock(): StoreLock {
	return storeLockOf(advisoryRuntime());
}

/**
 * The lock for a file that must not lose an update and must stay private, such as credentials:
 * pass it as {@link createStore}'s `lock`.
 *
 * - Mutations lock with `withLock`: a lock is never taken from a process that may still
 *   run, so a waiter fails with `LOCK` after `timeoutMs` instead.
 * - A store file that is a symbolic link is refused with `PATH` by every operation, on every
 *   platform.
 * - On POSIX, an existing directory must be owned by the current user and not writable by
 *   group or other users; otherwise reads and mutations fail with `PATH`, before any file is
 *   read or created. A file read must be owned by the current user, and group and other users
 *   must have no permission on it; otherwise the read, or the mutation that reads it, fails with
 *   `PATH`. `reset()` reads nothing, so it still removes such a file.
 * - The store is always private: any `access` but `"private"` is a `DEFINITION` error.
 *
 * @param options - `timeoutMs`: milliseconds a mutation waits for the lock before failing with
 *   `LOCK`; 40000 by default.
 * @throws {CrustStoreError} `DEFINITION` if `timeoutMs` is not a finite number of at least 0.
 */
export function strictLock({ timeoutMs }: Pick<LockOptions, "timeoutMs"> = {}): StoreLock {
	return storeLockOf(strictRuntime(timeoutMs));
}
