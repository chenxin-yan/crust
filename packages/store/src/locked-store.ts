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
import type { LockedMutations, StoreCore, StoreLock } from "./store-lock.ts";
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

/** Runs `task`, a write, holding a store file's lock across processes. */
type RunLocked = <T>(task: () => Promise<T>, signal: AbortSignal | undefined) => Promise<T>;

/**
 * The mutations of a store with a lock: each waits for the earlier ones on its file, then holds
 * the lock `runLocked` takes. `reset` removes the file under that lock, or finds nothing to remove.
 */
function lockedMutations<Config>(
	core: StoreCore<Config>,
	runLocked: RunLocked,
	reset: (signal: AbortSignal | undefined) => Promise<void>,
): LockedMutations<Config> {
	const { filePath, fields, pruneUnknown } = core;

	/** A write, serialized within the process, then locked across processes. */
	function mutate<T>(task: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
		return enqueue(filePath, () => runLocked(task, signal), signal);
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
		reset({ signal }: StoreMutationOptions = {}) {
			return enqueue(filePath, () => reset(signal), signal);
		},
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
		[storeLock]: {
			private: false,
			beforeRead: undefined,
			checkFile: undefined,
			mutations: (core) =>
				lockedMutations(
					core,
					(task, signal) =>
						withFileLock(core.filePath, task, {
							operation: "write",
							directoryMode: core.directoryMode,
							signal,
						}),
					(signal) =>
						withFileLock(core.filePath, () => deleteJson(core.filePath), {
							operation: "delete",
							directoryMode: core.directoryMode,
							signal,
						}),
				),
		},
	};
}

/**
 * The lock for a file that must not lose an update and must stay private, such as credentials:
 * pass it as {@link createStore}'s `lock`.
 *
 * - Mutations lock with `withLock`: a lock is never taken from a process that may still
 *   run, so a waiter fails with `LOCK` after `timeout` instead.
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
 * @param options - `timeout`: milliseconds a mutation waits for the lock before failing with
 *   `LOCK`; 40000 by default.
 * @throws {CrustStoreError} `DEFINITION` if `timeout` is not a finite number of at least 0.
 */
export function strictLock({ timeout }: Pick<LockOptions, "timeout"> = {}): StoreLock {
	checkLockTimeout("timeout", timeout);
	return {
		[storeLock]: {
			private: true,
			async beforeRead(filePath) {
				// A file in a directory others can write to may have been planted by them.
				await checkDirectory(filePath, "read");
				await refuseSymlink(filePath, "read");
			},
			checkFile: refuseExposedFile,
			mutations: (core) => {
				const runLocked = <T>(
					operation: "write" | "delete",
					task: () => Promise<T>,
					signal: AbortSignal | undefined,
				) =>
					withOperationLock(
						operation,
						core.filePath,
						async () => {
							await refuseSymlink(core.filePath, operation);
							return task();
						},
						{ signal, timeout },
					);
				return lockedMutations(
					core,
					(task, signal) => runLocked("write", task, signal),
					async (signal) => {
						// No directory means no store file: the reset is complete, and none is created. It
						// does not run the delete, which would be unlocked once another process creates the
						// store. lstat, so a dangling link at the directory path still meets the directory
						// checks.
						const missing = await process
							.getBuiltinModule("node:fs/promises")
							.lstat(process.getBuiltinModule("node:path").dirname(core.filePath))
							.then(
								() => false,
								(error: unknown) => isErrnoException(error) && error.code === "ENOENT",
							);
						if (!missing) {
							await runLocked("delete", () => deleteJson(core.filePath), signal);
						}
					},
				);
			},
		},
	};
}
