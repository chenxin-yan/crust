export type { StoreErrorCode, StoreValidationErrorDetails } from "./errors.ts";
export { CrustStoreError } from "./errors.ts";
export type { LockOptions } from "./lock.ts";
export { withLock } from "./lock.ts";
export type { PlatformEnv } from "./path.ts";
export { cacheDir, configDir, dataDir, stateDir } from "./path.ts";
export { fileLock, strictLock } from "./locked-store.ts";
export type { StoreLock } from "./store-lock.ts";
export { createStore } from "./store.ts";
export type {
	CreateStoreOptions,
	FieldDef,
	FieldsDef,
	FieldType,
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
} from "./types.ts";
