// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store
// ────────────────────────────────────────────────────────────────────────────

// Errors
export type { StoreErrorCode, ValidationErrorDetails } from "./errors.ts";
export { CrustStoreError } from "./errors.ts";
// Lock
export type { LockOptions } from "./lock.ts";
export { withLock } from "./lock.ts";
// Path
export type { PlatformEnv } from "./path.ts";
export { cacheDir, configDir, dataDir, stateDir } from "./path.ts";
// Store
export type { LockedFile, LockedFileOptions } from "./locked-file.ts";
export { lockedFile } from "./locked-file.ts";
export { fileLock, strictLock } from "./locked-store.ts";
export type { StoreLock } from "./store-lock.ts";
export { createStore } from "./store.ts";
// Types
export type {
	CreateStoreOptions,
	FieldDef,
	FieldsDef,
	InferStoreConfig,
	LockedStore,
	Store,
	StoreAccess,
	StoreFileObject,
	StoreFormat,
	StoreMutationOptions,
	StorePermissionBits,
	StoreReadResult,
	StoreUpdater,
	StoreValidatorIssue,
	ValueType,
} from "./types.ts";
