// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — JSON persistence primitives
// ────────────────────────────────────────────────────────────────────────────

import type { FileHandle } from "node:fs/promises";

import { isErrnoException } from "@crustjs/utils/error";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";

import { CrustStoreError } from "./errors.ts";
import type { IOErrorDetails } from "./errors.ts";
import type { StoreFileObject, StoreFormat } from "./types.ts";

/** An object, not an array or `null`: its keys hold values the store has not narrowed. */
function isFileObject(value: unknown): value is StoreFileObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ────────────────────────────────────────────────────────────────────────────
// WriteJsonOptions — File/directory permission control
// ────────────────────────────────────────────────────────────────────────────

/** Permission options for {@link writeJson}. */
export interface WriteJsonOptions {
	/**
	 * Unix permission bits for the persisted file (e.g. `0o600`).
	 *
	 * When set, the file is created with exactly these bits regardless of the
	 * process `umask` — the temp file is `chmod`ed before the atomic rename, so
	 * the final file is never momentarily more permissive. Effectively a no-op
	 * on Windows. When omitted, a replaced file keeps its current mode, and a new
	 * file gets the platform default.
	 */
	fileMode?: number | undefined;

	/**
	 * Unix permission bits for the parent directory (e.g. `0o700`).
	 *
	 * Applied only when this write actually creates the directory; a
	 * pre-existing directory is left untouched so callers retain control of it.
	 *
	 * Only the immediate parent receives the exact bits. Any ancestor
	 * directories created in the same `mkdir` call are subject to the process
	 * `umask` (`directoryMode & ~umask`) — relevant only when `directoryMode`
	 * sets bits that a common umask would clear (e.g. `0o755` under `umask 0o027`).
	 */
	directoryMode?: number | undefined;

	/**
	 * Whether the replacement gets the replaced file's owner on POSIX, as far as the process may
	 * give it. `true` by default; a strict store passes `false`, since its file is always its own.
	 */
	keepOwner?: boolean | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// readJson — Async JSON file read + parse
// ────────────────────────────────────────────────────────────────────────────

/**
 * The largest store file read or written. A store file may be one the user or another program
 * put there, and it is read whole into memory; 16 MiB is far above any settings, state or cache
 * document, and is the limit Crust already sets on a user-supplied file (`api preview --body @file`).
 */
export const MAX_FILE_BYTES: number = 16 * 1024 * 1024;

function notRegularFile(filePath: string): CrustStoreError {
	return new CrustStoreError("PATH", `Store file is not a regular file: ${filePath}`, {
		path: filePath,
	});
}

/**
 * Reads and parses a store file from disk, as JSON or with `format`.
 *
 * Returns `undefined` when the file does not exist (ENOENT), allowing callers
 * to fall back to defaults. Malformed text, or a root that is not an object, throws a
 * `CrustStoreError` with `PARSE` code — the store never silently recovers corrupt data.
 * Only a regular file (or a symbolic link to one) is read, never more than
 * {@link MAX_FILE_BYTES}, and a leading byte order mark is ignored.
 *
 * @param filePath - Absolute path to the store file.
 * @param format - The store's format; JSON without one.
 * @param checkFile - Throws for a file that must not be read, such as {@link refuseExposedFile}.
 *   Given the opened file's metadata, so it is the file that is read; when the file cannot be
 *   opened, its metadata at the path.
 * @returns The parsed object, or `undefined` if the file does not exist.
 * @throws {CrustStoreError} `PATH` if the path is not a regular file (a directory, FIFO or device)
 *   or the file is larger than the limit. What `checkFile` throws.
 * @throws {CrustStoreError} `PARSE` if the file is malformed or its root is not an object.
 * @throws {CrustStoreError} `IO` on filesystem read failures other than ENOENT.
 */
export async function readJson(
	filePath: string,
	format?: StoreFormat,
	checkFile?: StoreFileCheck,
): Promise<StoreFileObject | undefined> {
	const parse = format?.parse ?? JSON.parse;
	const notRegular = () => notRegularFile(filePath);
	// PATH, not PARSE: the file was not read, so nothing says it is corrupt and may be replaced.
	const tooLarge = () =>
		new CrustStoreError("PATH", `Store file is larger than 16 MiB: ${filePath}`, {
			path: filePath,
		});
	const readError = (err: unknown) =>
		new CrustStoreError(
			"IO",
			`Failed to read store file: ${filePath}`,
			{
				path: filePath,
				operation: "read",
			},
			err,
		);

	const fs = process.getBuiltinModule("node:fs/promises");
	let handle: FileHandle;
	try {
		// Non-blocking, so opening a FIFO without a writer returns at once; Windows has no such flag.
		handle = await whileBusy(() =>
			fs.open(filePath, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0)),
		);
	} catch (error: unknown) {
		// File not found is a normal case — nothing persisted yet
		if (isErrnoException(error) && error.code === "ENOENT") {
			return undefined;
		}
		if (isErrnoException(error) && error.code === "EISDIR") {
			throw notRegular();
		}
		// Another user's 0600 file cannot be opened: its metadata says it is unsafe, not unreadable.
		if (
			checkFile !== undefined &&
			isErrnoException(error) &&
			(error.code === "EACCES" || error.code === "EPERM")
		) {
			const stats = await fs.stat(filePath).catch(() => undefined);
			if (stats !== undefined) {
				checkFile(filePath, stats);
			}
		}
		throw readError(error);
	}

	let raw: string;
	try {
		const stats = await handle.stat();
		if (!stats.isFile()) {
			throw notRegular();
		}
		checkFile?.(filePath, stats);
		if (stats.size > MAX_FILE_BYTES) {
			throw tooLarge();
		}
		// Read to the end rather than trusting the size: the file may grow while it is read. One buffer,
		// grown only when full, and never more than one byte past the limit is asked for.
		let buffer = Buffer.allocUnsafe(stats.size + 1);
		let length = 0;
		for (;;) {
			if (length === buffer.length) {
				if (length > MAX_FILE_BYTES) {
					break;
				}
				const grown = Buffer.allocUnsafe(Math.min(length * 2, MAX_FILE_BYTES + 1));
				buffer.copy(grown, 0, 0, length);
				buffer = grown;
			}
			const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
			if (bytesRead === 0) {
				break;
			}
			length += bytesRead;
		}
		if (length > MAX_FILE_BYTES) {
			throw tooLarge();
		}
		// Editors on Windows may save a byte order mark, which JSON.parse rejects.
		raw = buffer.toString("utf8", 0, length).replace(/^\uFEFF/u, "");
	} catch (error: unknown) {
		throw error instanceof CrustStoreError ? error : readError(error);
	} finally {
		await handle.close().catch(() => {});
	}

	let root: unknown;
	try {
		// An async parse is awaited here: its rejection is a malformed file too, and the checks
		// below see what it resolved to, never its promise.
		root = await Promise.resolve(parse(raw));
		// `undefined` means no file: the file is there, so a write must not take it for missing.
		if (root === undefined) {
			throw new Error("the format's parse returned undefined");
		}
	} catch (error: unknown) {
		throw new CrustStoreError(
			"PARSE",
			`Malformed ${parse === JSON.parse ? "JSON in store" : "store"} file: ${filePath}`,
			{
				path: filePath,
			},
			error,
		);
	}
	if (isFileObject(root)) {
		return root;
	}
	// A syntactically valid non-object root is still corrupt store data; do not silently reset it.
	throw new CrustStoreError(
		"PARSE",
		`Expected ${format === undefined ? "a JSON" : "an"} object in store file: ${filePath}`,
		{ path: filePath },
	);
}

// Unix permission bits are meaningless on Windows (it uses ACLs, not POSIX
// bits) and chmod there can toggle the read-only attribute or throw. Ignore
// the modes entirely so behavior is a true no-op, as documented.
const isWindows = () => process.platform === "win32";

/** Whether a failed `chown` only means an unprivileged process cannot give a file away. */
function isChownErrorOk(err: unknown): boolean {
	if (!isErrnoException(err)) {
		return false;
	}
	if (err.code === "ENOSYS") {
		return true;
	}
	return process.getuid?.() !== 0 && (err.code === "EPERM" || err.code === "EINVAL");
}

/**
 * Creates the store file's parent directory if missing, enforcing `directoryMode`
 * exactly when this call created it. On POSIX, every directory it creates is flushed into
 * its parent, so the store file's directory survives a power loss.
 */
export async function ensureDirectory(filePath: string, mode: number | undefined): Promise<void> {
	const { chmod, mkdir } = process.getBuiltinModule("node:fs/promises");
	const { dirname } = process.getBuiltinModule("node:path");
	const directoryMode = isWindows() ? undefined : mode;
	const dir = dirname(filePath);
	let createdDir: string | undefined;
	try {
		// mkdir returns the first directory it created (or undefined if the directory already existed).
		createdDir = await mkdir(dir, { recursive: true, mode: directoryMode });
	} catch (error: unknown) {
		throw new CrustStoreError(
			"IO",
			`Failed to create store directory: ${dir}`,
			{
				path: filePath,
				operation: "write",
			},
			error,
		);
	}

	// mkdir's `mode` is masked by `umask`, so a chmod is needed to guarantee the requested bits.
	if (directoryMode !== undefined && createdDir !== undefined) {
		try {
			await chmod(dir, directoryMode);
		} catch (error: unknown) {
			throw new CrustStoreError(
				"IO",
				`Failed to set permissions on store directory: ${dir}`,
				{
					path: filePath,
					operation: "write",
				},
				error,
			);
		}
	}
	// A new directory's entry lives in its parent: flush the parent of each directory created.
	if (createdDir === undefined) {
		return;
	}
	for (let created = dir; ; created = dirname(created)) {
		await syncDirectory(created, "write");
		if (created === createdDir || dirname(created) === created) {
			break;
		}
	}
}

/**
 * Refuses a store file that is a symbolic link (on Windows, whatever `lstat` reports as one),
 * so nothing is read or written through it. A missing file passes.
 *
 * @throws {CrustStoreError} `PATH` when the file is a symbolic link.
 */
export async function refuseSymlink(
	filePath: string,
	operation: IOErrorDetails["operation"],
): Promise<void> {
	if ((await entryStats(filePath, operation))?.isSymbolicLink() === true) {
		throw new CrustStoreError(
			"PATH",
			`Refusing store file that is a symbolic link: ${filePath}. A strict store never reads or writes through a link; remove the link yourself.`,
			{ path: filePath, reason: "symlink" },
		);
	}
}

/** Throws for a store file {@link readJson} must not read, given the file's owner and mode. */
export type StoreFileCheck = (filePath: string, stats: { uid: number; mode: number }) => void;

/**
 * On POSIX, refuses a store file another user owns or that group or other users have any
 * permission on: a write would narrow it to 0600, but until then others could read it or change
 * it in place.
 *
 * @throws {CrustStoreError} `PATH` when the file is not private.
 */
export function refuseExposedFile(filePath: string, stats: { uid: number; mode: number }): void {
	if (!isWindows() && (stats.uid !== process.getuid?.() || (stats.mode & 0o077) !== 0)) {
		throw new CrustStoreError(
			"PATH",
			`Refusing store file that another user owns or that group or other users can access: ${filePath}. A strict store keeps its file private; if it is yours, remove the others' permissions (for example with chmod 600), otherwise delete it.`,
			{ path: filePath, reason: "file" },
		);
	}
}

/**
 * Refuses a link at a path {@link readJson} reported as no file: `open()` reports a link to
 * nothing as ENOENT too, and that is an entry, not an absent file. Anything else found there was
 * created after the read, which saw no file.
 *
 * @throws {CrustStoreError} `PATH` when the entry is a symbolic link.
 */
export async function refuseDanglingLink(filePath: string): Promise<void> {
	if ((await entryStats(filePath, "read"))?.isSymbolicLink() === true) {
		throw notRegularFile(filePath);
	}
}

/** What is at `filePath` itself, not what a link there points to; `undefined` when nothing is. */
async function entryStats(filePath: string, operation: IOErrorDetails["operation"]) {
	try {
		return await process.getBuiltinModule("node:fs/promises").lstat(filePath);
	} catch (error: unknown) {
		if (isErrnoException(error) && error.code === "ENOENT") {
			return undefined;
		}
		throw new CrustStoreError(
			"IO",
			`Failed to inspect store file: ${filePath}`,
			{ path: filePath, operation },
			error,
		);
	}
}

// ────────────────────────────────────────────────────────────────────────────
// writeJson — Atomic JSON file write (temp file + rename)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Atomically writes JSON text to disk using a temp-file-and-rename strategy.
 *
 * Steps:
 * 1. Creates the parent directory if it does not exist.
 * 2. Writes the text to a temporary file in the same directory and
 *    flushes it to disk (`fsync`), so a crash after the rename cannot leave an
 *    empty or partial file in place. On POSIX the temp file gets the replaced
 *    file's owner and, unless `fileMode` is set, its mode.
 * 3. Renames the temp file to the target path (atomic on local filesystems).
 *    On Windows, a rename blocked by another program's open handle (`EPERM`,
 *    `EACCES`, `EBUSY`) is retried for up to 2 seconds.
 * 4. On POSIX, flushes the directory (`fsync`), so the rename survives a power loss.
 *    Windows has no directory flush.
 *
 * The temp file is created exclusively (`wx`).
 *
 * If any step fails, the function cleans up the temp file (best-effort) and
 * throws a `CrustStoreError` with `IO` code.
 *
 * @param filePath - Absolute path to the target JSON store file.
 * @param json - The serialized document to persist.
 * @param options - Optional file/directory permission bits ({@link WriteJsonOptions}).
 * @throws {CrustStoreError} `IO` on filesystem write failures.
 */
export async function writeJson(
	filePath: string,
	json: string,
	options: WriteJsonOptions = {},
): Promise<void> {
	const { chmod, chown, open, rm, stat } = process.getBuiltinModule("node:fs/promises");
	const { dirname, join } = process.getBuiltinModule("node:path");
	// Not built from the file name, so a name at the filesystem's length limit can still be written.
	const tempPath = join(dirname(filePath), `.${crypto.randomUUID()}.tmp`);

	await ensureDirectory(filePath, options.directoryMode);

	try {
		// Like write-file-atomic and atomically: the replacement keeps the replaced file's owner
		// (e.g. under sudo) and mode (e.g. a user's `chmod 600`). Only a missing file has neither.
		const existing = isWindows()
			? undefined
			: await stat(filePath).catch((error: unknown) => {
					if (isErrnoException(error) && error.code === "ENOENT") {
						return undefined;
					}
					throw error;
				});
		const fileMode = isWindows()
			? undefined
			: (options.fileMode ?? (existing === undefined ? undefined : existing.mode & 0o7777));
		const handle = await open(tempPath, "wx", fileMode);
		try {
			await handle.writeFile(json, "utf8");
			await handle.sync();
		} finally {
			await handle.close();
		}
		// Before the chmod: chown clears setuid/setgid bits.
		if (existing !== undefined && options.keepOwner !== false) {
			await chown(tempPath, existing.uid, existing.gid).catch((error: unknown) => {
				if (!isChownErrorOk(error)) {
					throw error;
				}
			});
		}
		// Enforce the mode exactly regardless of `umask`. Done on the temp inode
		// before rename, which preserves the mode — so the final file is never
		// momentarily world-readable.
		if (fileMode !== undefined) {
			await chmod(tempPath, fileMode);
		}
	} catch (error: unknown) {
		await rm(tempPath, { force: true }).catch(() => {});

		throw new CrustStoreError(
			"IO",
			`Failed to write store file: ${filePath}`,
			{
				path: filePath,
				operation: "write",
			},
			error,
		);
	}

	try {
		await commit(tempPath, filePath);
	} catch (error: unknown) {
		await rm(tempPath, { force: true }).catch(() => {});

		throw new CrustStoreError(
			"IO",
			`Failed to finalize store file: ${filePath}`,
			{
				path: filePath,
				operation: "write",
			},
			error,
		);
	}

	await syncDirectory(filePath, "write");
}

/**
 * Replaces the store file with `document` as text: JSON, or what `format` writes. Refused when the
 * text is larger than {@link MAX_FILE_BYTES}, so a mutation never leaves a file the next read
 * rejects.
 *
 * @throws {CrustStoreError} `VALIDATION` when the text is too large; `IO` as {@link writeJson}.
 * @throws What `format.stringify` throws.
 */
export async function writeDocument(
	filePath: string,
	document: StoreFileObject,
	operation: "write" | "update" | "patch",
	format: StoreFormat | undefined,
	options: WriteJsonOptions,
): Promise<void> {
	const text =
		format === undefined
			? `${JSON.stringify(document, null, "\t")}\n`
			: // An unset field is not in the file: a format need not skip `undefined` as JSON does.
				format.stringify(
					Object.fromEntries(Object.entries(document).filter(([, value]) => value !== undefined)),
				);
	if (Buffer.byteLength(text) > MAX_FILE_BYTES) {
		const issue = { message: "the file would be larger than 16 MiB", path: "" };
		throw new CrustStoreError(
			"VALIDATION",
			`Store validation failed (${operation}) in ${filePath}: ${issue.message}`,
			{ path: filePath, operation, issues: [issue] },
		);
	}
	await writeJson(filePath, text, options);
}

/**
 * Flushes the directory that holds `filePath`, so a completed rename, delete, or `mkdir` of
 * `filePath` survives a power loss. POSIX only: Windows cannot open a directory for flushing.
 * A missing directory has nothing to flush.
 */
async function syncDirectory(filePath: string, operation: "write" | "delete"): Promise<void> {
	if (isWindows()) {
		return;
	}
	const dir = process.getBuiltinModule("node:path").dirname(filePath);
	try {
		const handle = await process.getBuiltinModule("node:fs/promises").open(dir, "r");
		try {
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch (error: unknown) {
		if (isErrnoException(error) && error.code === "ENOENT") {
			return;
		}
		throw new CrustStoreError(
			"IO",
			`Failed to flush store directory: ${dir}`,
			{ path: filePath, operation },
			error,
		);
	}
}

/** How long an open or rename blocked by another program's open handle is retried on Windows. */
const BUSY_RETRY_MS = 2000;
export const MAX_RETRY_DELAY_MS = 100;
const BUSY_CODES: ReadonlySet<string> = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Sleeps `ms`; an abort rejects with `signal.reason`. */
export async function abortableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
	await process
		.getBuiltinModule("node:timers/promises")
		.setTimeout(ms, undefined, { signal })
		.catch(() => signal?.throwIfAborted());
}

/**
 * Runs `fn`, an open or a rename of the store file, again while Windows reports the file busy.
 *
 * Windows refuses to open or replace a file that another process holds in a conflicting way,
 * including another process replacing this store, an antivirus scanner, or an indexer; such
 * handles are usually brief.
 */
async function whileBusy<T>(fn: () => Promise<T>): Promise<T> {
	const start = Date.now();
	for (let delay = 1; ; delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS)) {
		try {
			return await fn();
		} catch (error: unknown) {
			const busy = isWindows() && isErrnoException(error) && BUSY_CODES.has(error.code ?? "");
			if (!busy || Date.now() - start >= BUSY_RETRY_MS) {
				throw error;
			}
		}
		await process.getBuiltinModule("node:timers/promises").setTimeout(delay);
	}
}

/** Renames `tempPath` over `filePath`. */
async function commit(tempPath: string, filePath: string): Promise<void> {
	const { rename } = process.getBuiltinModule("node:fs/promises");
	return whileBusy(() => rename(tempPath, filePath));
}

// ────────────────────────────────────────────────────────────────────────────
// deleteJson — Store file deletion
// ────────────────────────────────────────────────────────────────────────────

/**
 * Deletes a persisted store file from disk.
 *
 * Silently succeeds when the file does not exist (ENOENT) — deleting an
 * already-absent file is not an error. On POSIX the directory is then flushed,
 * so a completed delete survives a power loss.
 *
 * @param filePath - Absolute path to the JSON store file to delete.
 * @throws {CrustStoreError} `IO` on filesystem deletion failures other than ENOENT.
 */
export async function deleteJson(filePath: string): Promise<void> {
	try {
		await process.getBuiltinModule("node:fs/promises").rm(filePath, { force: true });
	} catch (error: unknown) {
		throw new CrustStoreError(
			"IO",
			`Failed to delete store file: ${filePath}`,
			{
				path: filePath,
				operation: "delete",
			},
			error,
		);
	}
	await syncDirectory(filePath, "delete");
}

// ────────────────────────────────────────────────────────────────────────────
// withFileLock — Cross-process advisory lock
// ────────────────────────────────────────────────────────────────────────────

/** A lock older than this was left behind: a mutation takes milliseconds. */
const STALE_LOCK_MS = 10_000;

/** Options for {@link withFileLock}. */
export interface FileLockOptions {
	/**
	 * `"write"` creates a missing parent directory to hold the lock; `"delete"` finds no file to
	 * delete there and returns without running `fn`.
	 */
	readonly operation: "write" | "delete";
	/** Applied when acquiring the lock creates the parent directory, as in {@link writeJson}. */
	readonly directoryMode?: number | undefined;
	/** Stops waiting for the lock: rejects with `signal.reason`. Not observed once the lock is held. */
	readonly signal?: AbortSignal | undefined;
}

/** Whether a process with `pid` exists; `unknown` when the probe fails for another reason. */
export function probeProcess(pid: number): "exists" | "gone" | "unknown" {
	try {
		process.kill(pid, 0);
		return "exists";
	} catch (error: unknown) {
		if (!isErrnoException(error)) {
			return "unknown";
		}
		if (error.code === "ESRCH") {
			return "gone";
		}
		// EPERM: the process exists but belongs to another user.
		return error.code === "EPERM" ? "exists" : "unknown";
	}
}

// On Windows a create or delete that races another process's delete of the same file fails with
// an access error. TODO: Bun reports the delete's EPERM as EFAULT; drop EFAULT here once
// https://github.com/oven-sh/bun/issues/48811 is fixed.
export const isWindowsContention = (err: unknown): boolean =>
	isWindows() && isErrnoException(err) && (err.code === "EFAULT" || BUSY_CODES.has(err.code ?? ""));

/**
 * Creates the lock file `path` exclusively (`wx`) with `mode` and writes `content` to it.
 *
 * @returns `false` when the file already exists.
 * @throws The error of the create; or, after removing the file this call created, of writing or
 *   closing it. With `onWriteError`, a failed write goes to it instead and the lock is kept.
 */
export async function createLockFile(
	path: string,
	content: string,
	mode: number | undefined,
	onWriteError?: (error: unknown) => void,
): Promise<boolean> {
	const { open, rm } = process.getBuiltinModule("node:fs/promises");
	let handle;
	try {
		handle = await open(path, "wx", mode);
	} catch (error: unknown) {
		if (isErrnoException(error) && error.code === "EEXIST") {
			return false;
		}
		throw error;
	}
	try {
		try {
			await handle.writeFile(content);
		} catch (error: unknown) {
			if (onWriteError === undefined) {
				throw error;
			}
			onWriteError(error);
		}
		await handle.close();
	} catch (error: unknown) {
		await handle.close().catch(() => {});
		// This call created the file: a lock left behind would block every waiter, and an empty one
		// cannot be told from another process's.
		await rm(path, { force: true }).catch(() => {});
		throw error;
	}
	return true;
}

/**
 * Removes the lock file `path` if `isOwn` resolves `true` for it. A refused read or delete is tried
 * again, three tries in all, each checking the owner first: a lock left behind blocks every waiter.
 *
 * @throws The last error when every try is refused.
 */
export async function releaseLockFile(
	path: string,
	isOwn: (path: string) => Promise<boolean>,
): Promise<void> {
	const { rm } = process.getBuiltinModule("node:fs/promises");
	let error: unknown;
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			if (!(await isOwn(path))) {
				return;
			}
			await rm(path, { force: true });
			return;
		} catch (error_: unknown) {
			if (isErrnoException(error_) && error_.code === "ENOENT") {
				return;
			}
			error = error_;
		}
		await process.getBuiltinModule("node:timers/promises").setTimeout(10);
	}
	throw error;
}

/**
 * The pid a lock file names, or `undefined` when it has none: not a regular file, not yet written,
 * or another host's.
 *
 * @throws The error of reading the file.
 */
async function lockPid(lockPath: string): Promise<number | undefined> {
	const fs = process.getBuiltinModule("node:fs/promises");
	// A lock is a file of its own: a link or a device at the path, as a cloned folder can hold, is not read.
	if (!(await fs.lstat(lockPath)).isFile()) {
		return undefined;
	}
	const text = await fs.readFile(lockPath, "utf8");
	try {
		const owner = parseJsonText(text);
		// A pid only identifies a process on the host that wrote it.
		return isJsonObject(owner) &&
			owner.host === process.getBuiltinModule("node:os").hostname() &&
			typeof owner.pid === "number"
			? owner.pid
			: undefined;
	} catch {
		return undefined;
	}
}

/** {@link lockPid}, `undefined` when the file cannot be read either. */
const readLockPid = (lockPath: string): Promise<number | undefined> =>
	lockPid(lockPath).catch(() => undefined);

/** Whether the lock was left behind: its process is gone, or it is older than {@link STALE_LOCK_MS}. */
async function isStaleLock(lockPath: string): Promise<boolean> {
	const pid = await readLockPid(lockPath);
	// The owner may have released the lock and exited since that read, and the path may now hold
	// a successor's lock: only a lock that still names the dead process was left behind.
	if (
		pid !== undefined &&
		probeProcess(pid) !== "exists" &&
		(await readLockPid(lockPath)) === pid
	) {
		return true;
	}
	return process
		.getBuiltinModule("node:fs/promises")
		.lstat(lockPath)
		.then(
			(lock) => Date.now() - lock.mtimeMs > STALE_LOCK_MS,
			() => false,
		);
}

/**
 * Runs `fn` while holding `<filePath>.lock`, an advisory lock shared by every
 * process that uses this function on the same file. A store with a `fileLock` holds it
 * around each mutation of its file. It does not reenter: `fn` must not take it again.
 *
 * The lock file is created exclusively (`wx`) and holds the owner's pid and host.
 * Waiters retry with a growing, jittered delay and remove a lock whose process
 * is gone or that is older than 10 seconds. After `fn` settles the lock is removed,
 * unless a takeover has put another process's lock at the path.
 *
 * shortcut: checking a lock and removing it are two steps, so two waiters that find the
 * same abandoned lock at the same instant can both take it, and a mutation running past
 * 10 seconds loses its lock; either costs lost updates, never a corrupt file. A store that
 * cannot accept that takes a `strictLock`, which locks with `withLock` instead.
 *
 * `filePath` must be absolute, like a store's `dirPath`: a relative one would follow the working
 * directory while the call waits.
 *
 * @throws {CrustStoreError} `PATH` when `filePath` is not absolute.
 * @throws {CrustStoreError} `IO` when the lock file cannot be created or an abandoned one removed.
 */
export async function withFileLock<T>(
	filePath: string,
	fn: () => Promise<T>,
	options: FileLockOptions & { readonly operation: "write" },
): Promise<T>;
export async function withFileLock(
	filePath: string,
	fn: () => Promise<void>,
	options: FileLockOptions & { readonly operation: "delete" },
): Promise<void>;
export async function withFileLock<T>(
	filePath: string,
	fn: () => Promise<T>,
	options: FileLockOptions,
): Promise<T | undefined> {
	// The host's rule, since the path is opened here: `C:/state.json` is relative outside Windows.
	if (!process.getBuiltinModule("node:path").isAbsolute(filePath)) {
		throw new CrustStoreError("PATH", "filePath must be an absolute path", { path: filePath });
	}
	const { rm } = process.getBuiltinModule("node:fs/promises");
	const lockPath = `${filePath}.lock`;
	const lockError = (err: unknown) =>
		new CrustStoreError(
			"IO",
			`Failed to lock store file: ${filePath}`,
			{ path: filePath, operation: options.operation },
			err,
		);
	// Before the lock exists, so a failure here leaves nothing to clean up.
	let owner: string;
	try {
		const host = process.getBuiltinModule("node:os").hostname();
		owner = JSON.stringify({ pid: process.pid, host });
	} catch (error: unknown) {
		throw lockError(error);
	}
	// Windows contention lasts until it outlasts a stale lock.
	let refusedSince: number | undefined;
	const isContention = (err: unknown): boolean => {
		if (!isWindowsContention(err)) {
			return false;
		}
		refusedSince ??= Date.now();
		return Date.now() - refusedSince < STALE_LOCK_MS;
	};
	// An unnamed lock of ours is only taken over by age, so it is still ours to remove.
	let named = true;
	for (let delay = 1; ; delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS)) {
		options.signal?.throwIfAborted();
		try {
			// Creating the file took the lock; one without an owner is only recovered by age.
			if (
				await createLockFile(lockPath, owner, undefined, () => {
					named = false;
				})
			) {
				break;
			}
		} catch (error: unknown) {
			if (isErrnoException(error) && error.code === "ENOENT") {
				// No directory means no store file: the delete is complete. Running `fn` now would run it
				// unlocked, after another process may have created the store.
				if (options.operation === "delete") {
					return undefined;
				}
				await ensureDirectory(filePath, options.directoryMode);
				continue;
			}
			if (!isContention(error)) {
				throw lockError(error);
			}
		}
		const removed =
			(await isStaleLock(lockPath)) &&
			(await rm(lockPath, { force: true }).then(
				() => true,
				(error: unknown) => {
					if (!isContention(error)) {
						throw lockError(error);
					}
					return false;
				},
			));
		if (!removed) {
			await abortableSleep(delay * (1 + Math.random()), options.signal);
		}
	}
	try {
		return await fn();
	} finally {
		// After a takeover the path may hold another process's lock: remove only our own. A lock
		// left behind stalls this process's next mutation for 10 seconds. An unnamed one is removed
		// once, unchecked: a later try could remove a successor's lock.
		await (
			named
				? releaseLockFile(lockPath, async (path) => (await lockPid(path)) === process.pid)
				: rm(lockPath, { force: true })
		).catch(() => {});
	}
}
