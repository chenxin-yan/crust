// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — fileLock and strictLock: what a store gains with a lock
// ────────────────────────────────────────────────────────────────────────────

import { isErrnoException } from "@crustjs/utils/error";

import { CrustStoreError } from "./errors.ts";
import { checkDirectory, checkLockTimeout, withOperationLock } from "./lock.ts";
import type { LockOptions } from "./lock.ts";
import { inFileOrder, withUnknownKeys } from "./merge.ts";
import { deleteJson, refuseExposedFile, refuseSymlink, withFileLock } from "./persistence.ts";
import { storeLock } from "./store-lock.ts";
import type { LockedMutations, StoreCore, StoreLock, StoreLockRuntime } from "./store-lock.ts";
import type { StoreFileObject, StoreMutationOptions } from "./types.ts";

/** Tail of each store file's mutation queue, shared by every store instance in the process. */
const mutationQueues = new Map<string, Promise<unknown>>();

/**
 * Runs `task` after every mutation already queued for `filePath` settles, in call order.
 * An abort while queued rejects at once with `signal.reason`, and `task` never runs.
 */
function enqueue<T>(
	filePath: string,
	task: () => Promise<T>,
	signal: AbortSignal | undefined,
): Promise<T> {
	let started = false;
	const run = (mutationQueues.get(filePath) ?? Promise.resolve()).then(() => {
		started = true;
		signal?.throwIfAborted();
		return task();
	});
	const tail = run.catch(() => {});
	mutationQueues.set(filePath, tail);
	// The cleanup returns a boolean, so the detached chain never resolves with the caller's config.
	void tail.then(() => mutationQueues.get(filePath) === tail && mutationQueues.delete(filePath));
	if (signal === undefined) {
		return run;
	}
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => {
			if (!started) {
				reject(signal.reason);
			}
		};
		if (signal.aborted) {
			onAbort();
		}
		signal.addEventListener("abort", onAbort, { once: true });
		run.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

type Write = StoreLockRuntime["write"];
type Remove = StoreLockRuntime["remove"];

/**
 * A lock's runtime from its `write` and `remove`, which hold the lock across processes: each is
 * queued here behind the earlier mutations of its file in the process.
 */
function lockRuntime(
	isPrivate: boolean,
	beforeRead: StoreLockRuntime["beforeRead"],
	checkFile: StoreLockRuntime["checkFile"],
	write: Write,
	remove: Remove,
): StoreLockRuntime {
	const queuedWrite: Write = (filePath, directoryMode, task, signal) =>
		enqueue(filePath, () => write(filePath, directoryMode, task, signal), signal);
	const queuedRemove: Remove = (filePath, signal) =>
		enqueue(filePath, () => remove(filePath, signal), signal);
	return {
		private: isPrivate,
		beforeRead,
		checkFile,
		write: queuedWrite,
		remove: queuedRemove,
		mutations: (core) => lockedMutations(core, queuedWrite, queuedRemove),
	};
}

/** The mutations of a store with a lock, over the lock's queued `write` and `remove`. */
function lockedMutations<Config>(
	core: StoreCore<Config>,
	write: Write,
	remove: Remove,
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
 * The lock for a store whose file several processes change: pass it as {@link createStore}'s
 * `lock`. Mutations hold an advisory lock file (`<file>.lock`) and retry until they get it; a
 * lock left by a process that has exited is taken over at once, any other after 10 seconds.
 *
 * For a file that must never lose an update, use {@link strictLock}.
 */
export function fileLock(): StoreLock {
	return {
		[storeLock]: lockRuntime(
			false,
			undefined,
			undefined,
			(filePath, directoryMode, task, signal) =>
				withFileLock(filePath, task, { operation: "write", directoryMode, signal }),
			(filePath, signal) =>
				withFileLock(filePath, () => deleteJson(filePath), { operation: "delete", signal }),
		),
	};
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
 * Every process that opens the file must use it: a {@link fileLock} still takes a lock over
 * after 10 seconds.
 *
 * @param options - `timeoutMs`: milliseconds a mutation waits for the lock before failing with
 *   `LOCK`; 40000 by default.
 * @throws {CrustStoreError} `DEFINITION` if `timeoutMs` is not a finite number of at least 0.
 */
export function strictLock({ timeoutMs }: Pick<LockOptions, "timeoutMs"> = {}): StoreLock {
	checkLockTimeout(timeoutMs);
	const runLocked = <T>(
		operation: "write" | "delete",
		filePath: string,
		task: () => Promise<T>,
		signal: AbortSignal | undefined,
	) =>
		withOperationLock(
			operation,
			filePath,
			async () => {
				await refuseSymlink(filePath, operation);
				return task();
			},
			{ signal, timeoutMs },
		);
	return {
		[storeLock]: lockRuntime(
			true,
			async (filePath) => {
				// A file in a directory others can write to may have been planted by them.
				await checkDirectory(filePath, "read");
				await refuseSymlink(filePath, "read");
			},
			refuseExposedFile,
			(filePath, _directoryMode, task, signal) => runLocked("write", filePath, task, signal),
			async (filePath, signal) => {
				// No directory means no store file: the reset is complete, and none is created. It
				// does not run the delete, which would be unlocked once another process creates the
				// store. lstat, so a dangling link at the directory path still meets the directory
				// checks.
				const missing = await process
					.getBuiltinModule("node:fs/promises")
					.lstat(process.getBuiltinModule("node:path").dirname(filePath))
					.then(
						() => false,
						(error: unknown) => isErrnoException(error) && error.code === "ENOENT",
					);
				if (!missing) {
					await runLocked("delete", filePath, () => deleteJson(filePath), signal);
				}
			},
		),
	};
}
