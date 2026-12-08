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
export { createDocumentStore } from "./document-store.ts";
export { createStore } from "./store.ts";
// Types
export type {
	CoreFieldDef,
	CoreFieldsDef,
	CreateStoreOptions,
	DocumentStore,
	DocumentStoreOptions,
	FieldDef,
	FieldsDef,
	InferStoreConfig,
	Store,
	StoreAccess,
	StoreDocument,
	StoreFileObject,
	StoreFormat,
	StoreMutationOptions,
	StorePermissionBits,
	StoreUpdater,
	StoreValidatorIssue,
	ValueType,
} from "./types.ts";
