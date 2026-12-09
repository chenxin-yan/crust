// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — The advisory and the strict lock, for a store and for a whole file
// ────────────────────────────────────────────────────────────────────────────

import { isErrnoException } from "@crustjs/utils/error";

import { checkDirectory, checkLockTimeout, withOperationLock } from "./lock.ts";
import { deleteJson, refuseExposedFile, refuseSymlink, withFileLock } from "./persistence.ts";
import type { FileLockRuntime } from "./store-lock.ts";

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

type Write = FileLockRuntime["write"];
type Remove = FileLockRuntime["remove"];

/**
 * A lock's runtime from its `write` and `remove`, which hold the lock across processes: each is
 * queued here behind the earlier mutations of its file in the process.
 */
function lockRuntime(
	isPrivate: boolean,
	beforeRead: FileLockRuntime["beforeRead"],
	checkFile: FileLockRuntime["checkFile"],
	write: Write,
	remove: Remove,
): FileLockRuntime {
	return {
		private: isPrivate,
		beforeRead,
		checkFile,
		write: (filePath, directoryMode, task, signal) =>
			enqueue(filePath, () => write(filePath, directoryMode, task, signal), signal),
		remove: (filePath, signal) => enqueue(filePath, () => remove(filePath, signal), signal),
	};
}

/** The advisory lock of `fileLock()` and `lockedFile()`: `<file>.lock`, taken over when stale. */
export function advisoryRuntime(): FileLockRuntime {
	return lockRuntime(
		false,
		undefined,
		undefined,
		(filePath, directoryMode, task, signal) =>
			withFileLock(filePath, task, { operation: "write", directoryMode, signal }),
		(filePath, signal) =>
			withFileLock(filePath, () => deleteJson(filePath), { operation: "delete", signal }),
	);
}

/**
 * The strict lock of `strictLock()` and `strictFile()`: `withLock`, a private file that is not a
 * link, in a directory only its user can write to.
 *
 * @throws {CrustStoreError} `DEFINITION` if `timeoutMs` is not a finite number of at least 0.
 */
export function strictRuntime(timeoutMs: number | undefined): FileLockRuntime {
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
	return lockRuntime(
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
	);
}
