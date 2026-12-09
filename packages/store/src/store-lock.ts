// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — What a lock value carries for the store it is passed to
// ────────────────────────────────────────────────────────────────────────────

import type { StoreValidationErrorDetails } from "./errors.ts";
import type { StoreFileCheck } from "./persistence.ts";
import type { FieldsDef, LockedStore, StoreFileObject } from "./types.ts";

/**
 * Where a lock value carries its code. `createStore` reaches locking, the mutation queue,
 * `update` and `patch` only through it, so a store without a lock is bundled without them.
 */
export const storeLock: unique symbol = Symbol("crust.storeLock");

/**
 * A lock for {@link createStore}'s `lock` option: {@link fileLock} or {@link strictLock}.
 * It gives the store `update` and `patch`, and holds across processes while a mutation runs.
 */
export interface StoreLock {
	/** @internal */
	readonly [storeLock]: StoreLockRuntime;
}

/** @internal The parts of a store its lock builds the mutations from. */
export interface StoreCore<Config> {
	readonly filePath: string;
	readonly fields: FieldsDef;
	readonly pruneUnknown: boolean;
	/** Applied when taking the lock creates the store's directory, as a write would. */
	readonly directoryMode: number | undefined;
	/** The file's object, or `undefined` when there is no file. */
	readPersisted(): Promise<StoreFileObject | undefined>;
	/** The declared fields of a persisted object, with defaults and core coercion applied. */
	toDocument(persisted: StoreFileObject | undefined): StoreFileObject;
	/** Checks `state` against the field definitions; wrapped, as a field may be named `then`. */
	validate(
		state: StoreFileObject,
		operation: StoreValidationErrorDetails["operation"],
	): Promise<{ readonly config: Config }>;
	/**
	 * Validates `config` and replaces the file with it. With `prune`, only declared keys are
	 * written; `arrange` adds to and orders what is written.
	 */
	persist(
		config: Readonly<Partial<Config>>,
		operation: Exclude<StoreValidationErrorDetails["operation"], "read">,
		prune: boolean,
		arrange?: (normalized: StoreFileObject) => StoreFileObject,
	): Promise<Config>;
}

/** @internal The mutations a lock gives a store. */
export type LockedMutations<Config> = Pick<
	LockedStore<Config>,
	"write" | "update" | "patch" | "reset"
>;

/**
 * @internal A lock's file operations, without the typed store's mutations: what a whole file
 * from `@crustjs/store/file` takes, so it is bundled without them.
 */
export interface FileLockRuntime {
	/** A strict lock's store is private whatever `access` says. */
	readonly private: boolean;
	/** Runs before every read: a strict lock's directory and link checks. */
	readonly beforeRead: ((filePath: string) => Promise<void>) | undefined;
	/** Runs on the file every read opens: a strict lock's private-file check. */
	readonly checkFile: StoreFileCheck | undefined;
	/**
	 * Runs `task`, a write of `filePath`, after the file's earlier mutations in the process and
	 * holding its lock. `directoryMode` is for a directory that taking the lock creates.
	 */
	readonly write: <T>(
		filePath: string,
		directoryMode: number | undefined,
		task: () => Promise<T>,
		signal: AbortSignal | undefined,
	) => Promise<T>;
	/** Removes the file at `filePath`, queued and locked as a write; no file is not an error. */
	readonly remove: (filePath: string, signal: AbortSignal | undefined) => Promise<void>;
}

/** @internal */
interface StoreLockRuntime extends FileLockRuntime {
	/** The store's mutations, each queued within the process and holding the lock. */
	readonly mutations: <Config>(core: StoreCore<Config>) => LockedMutations<Config>;
}
