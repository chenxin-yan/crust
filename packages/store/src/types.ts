// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Public type contracts
// ────────────────────────────────────────────────────────────────────────────

import type { JsonCompatible } from "@crustjs/utils/json";
import type { BaseValueType, ResolvePrimitive } from "@crustjs/utils/primitive";
import type { InferOutput, StandardSchema } from "@crustjs/utils/schema";

import type { CrustStoreError } from "./errors.ts";

// ────────────────────────────────────────────────────────────────────────────
// Primitive type vocabulary
// ────────────────────────────────────────────────────────────────────────────

/** Supported type literals for store fields. */
export type ValueType = BaseValueType;

// ────────────────────────────────────────────────────────────────────────────
// FieldDef — Store field definition (discriminated by `type` × `array`)
// ────────────────────────────────────────────────────────────────────────────

/** Shared fields present on every store field definition. */
interface FieldDefBase<V> {
	/** Standard Schemas are an exclusive definition mode. */
	schema?: never;
	/** A raw field is an exclusive definition mode. */
	raw?: never;

	/**
	 * Optional per-field validation function.
	 *
	 * Called during `read`, `write`, `update`, and `patch` operations when
	 * the field has a value (not `undefined`).
	 *
	 * Return shapes:
	 * - `void` (or `Promise<void>`) — validation-only; the input value is
	 *   persisted as-is.
	 * - `{ value }` (or `Promise<{ value }>`) — a transform produced an
	 *   output within the field's declared type. On `write` / `update` /
	 *   `patch`, the transformed value replaces the input before
	 *   persistence and is re-validated once to catch read-unstable
	 *   transforms. Outputs outside the declared type are rejected with
	 *   `VALIDATION`. On `read`, the transformed value is discarded —
	 *   core fields return their defaulted, type-coerced input value.
	 * - Throwing an error — the value is rejected; the error message is
	 *   captured as a validation issue with the field name as `path`.
	 *
	 * @param value - The field value to validate.
	 */
	validate?:
		| ((value: V) => void | Promise<void> | { value: V } | Promise<{ value: V }>)
		| undefined;
}

// ── Scalar fields ─────────────────────────────────────────────────────────

/** Base for scalar (non-array) fields — `array` must be omitted. */
interface ScalarFieldBase<V> extends FieldDefBase<V> {
	/** Must be omitted for scalar fields — set to `true` for array fields. */
	array?: never;
}

/** A scalar string field. */
interface StringFieldDef extends ScalarFieldBase<string> {
	type: "string";
	/** Default string value when the field is not persisted. */
	default?: string | undefined;
	/** The only values the field accepts; a literal tuple narrows its type to their union. */
	choices?: ReadonlyArray<string> | undefined;
}

/** A scalar number field. */
interface NumberFieldDef extends ScalarFieldBase<number> {
	type: "number";
	/** Default number value when the field is not persisted. */
	default?: number | undefined;
	choices?: never;
}

/** A scalar boolean field. */
interface BooleanFieldDef extends ScalarFieldBase<boolean> {
	type: "boolean";
	/** Default boolean value when the field is not persisted. */
	default?: boolean | undefined;
	choices?: never;
}

// ── Array fields ──────────────────────────────────────────────────────────

/** Base for array fields — `array` is required as `true`. */
interface ArrayFieldBase<V> extends FieldDefBase<V> {
	/** Collect values into an array. */
	array: true;
}

/** An array of strings field. */
interface StringArrayFieldDef extends ArrayFieldBase<Array<string>> {
	type: "string";
	/** Default string array value when the field is not persisted. */
	default?: ReadonlyArray<string> | undefined;
	/** The only values each item accepts; a literal tuple narrows the item type to their union. */
	choices?: ReadonlyArray<string> | undefined;
}

/** An array of numbers field. */
interface NumberArrayFieldDef extends ArrayFieldBase<Array<number>> {
	type: "number";
	/** Default number array value when the field is not persisted. */
	default?: ReadonlyArray<number> | undefined;
	choices?: never;
}

/** An array of booleans field. */
interface BooleanArrayFieldDef extends ArrayFieldBase<Array<boolean>> {
	type: "boolean";
	/** Default boolean array value when the field is not persisted. */
	default?: ReadonlyArray<boolean> | undefined;
	choices?: never;
}

/** A field whose Standard Schema exclusively owns its value semantics. */
interface SchemaFieldDef {
	/** Standard Schema that owns validation, transformation, defaults, and optionality. */
	schema: StandardSchema<unknown, unknown>;
	raw?: never;
	// Keep these discriminants so core-field validate callbacks retain contextual typing.
	type?: BaseValueType;
	array?: true;
	default?: never;
	validate?: never;
	choices?: never;
}

/**
 * A field the store keeps as the file holds it: `read()` returns the value as the file's format
 * parsed it, which for a custom `format` need not be JSON, with no default, coercion or check. A
 * mutation writes a value only if it survives a JSON round trip; `undefined` removes the key.
 */
interface RawFieldDef {
	raw: true;
	schema?: never;
	type?: never;
	array?: never;
	default?: never;
	validate?: never;
	choices?: never;
}

/**
 * Defines a single field in a store's config schema.
 *
 * Core definitions are discriminated by `type` and `array`. Schema-backed
 * definitions use a `schema` key and cannot mix schema semantics with
 * `default` or `validate`. A raw definition, `{ raw: true }`, keeps the value as
 * the file holds it and takes no other key.
 *
 * @example
 * ```ts
 * const fields = {
 *   theme: { type: "string", default: "light" },
 *   port: { schema: z.coerce.number().int().positive() },
 *   extra: { raw: true },
 * } satisfies FieldsDef;
 * ```
 */
/** Core field definition (primitive or primitive array, without `schema` or `raw`). */
export type CoreFieldDef =
	| StringFieldDef
	| NumberFieldDef
	| BooleanFieldDef
	| StringArrayFieldDef
	| NumberArrayFieldDef
	| BooleanArrayFieldDef;

/** Record mapping field names to core field definitions. */
export type CoreFieldsDef = Record<string, CoreFieldDef>;

export type FieldDef = CoreFieldDef | SchemaFieldDef | RawFieldDef;

/** Record mapping field names to their definitions. */
export type FieldsDef = Record<string, FieldDef>;

/**
 * A field whose schema outputs JSON data. Distributes, so a widened {@link FieldDef} union is
 * checked member by member: its schema member, whose output is `unknown`, is refused.
 */
type JsonCompatibleField<D> = D extends { schema: infer S extends StandardSchema }
	? Exclude<InferOutput<S>, undefined> extends JsonCompatible<Exclude<InferOutput<S>, undefined>>
		? D
		: D & {
				readonly FIX_JSON_OUTPUT: "store schema output must be JSON data: objects, arrays, strings, finite numbers, booleans, or null (not Date, Map, Set, bigint, functions, or undefined outside optional properties)";
			}
	: D;

type JsonCompatibleFields<F extends FieldsDef> = { [K in keyof F]: JsonCompatibleField<F[K]> };

/**
 * An object as a store file holds it, keyed by field name: what the format's `parse` returned, or
 * what a mutation is about to write. The store narrows only the declared fields it reads.
 */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- A store file holds whatever its format parsed: the store narrows only the declared fields it reads and carries every other key to stringify untouched.
export type StoreFileObject = { readonly [key: string]: unknown };

// ────────────────────────────────────────────────────────────────────────────
// InferStoreConfig — Type inference from field definitions
// ────────────────────────────────────────────────────────────────────────────

/**
 * Infer the resolved type for a single field definition.
 *
 * - **raw** → `unknown`: the value as the file's format parsed it
 * - **schema** → the schema's exact output type
 * - **array** → `primitive[]` (or `primitive[] | undefined` if no default)
 * - **has default** → `primitive` (guaranteed present)
 * - **no default** → `primitive | undefined` (optional)
 */
type InferFieldValue<F extends FieldDef> = F extends { raw: true }
	? unknown
	: F extends { schema: infer S extends StandardSchema }
		? InferOutput<S>
		: F extends { type: ValueType }
			? F extends { array: true }
				? F extends { default: ReadonlyArray<ResolvePrimitive<F["type"]>> }
					? Array<FieldItem<F>>
					: Array<FieldItem<F>> | undefined
				: F extends { default: ResolvePrimitive<F["type"]> }
					? FieldItem<F>
					: FieldItem<F> | undefined
			: never;

/** A core field's value, or one item of an array field: its `choices` union when declared. */
type FieldItem<F extends { type: ValueType }> = F extends {
	choices: ReadonlyArray<infer C extends string>;
}
	? C
	: ResolvePrimitive<F["type"]>;

/**
 * Maps a full {@link FieldsDef} record to the inferred config object type.
 *
 * @example
 * ```ts
 * type Config = InferStoreConfig<{
 *   theme: { type: "string"; default: "light" };
 *   verbose: { type: "boolean" };
 * }>;
 * // → { theme: string; verbose: boolean | undefined }
 * ```
 */
export type InferStoreConfig<F extends FieldsDef> = {
	[K in keyof F]: InferFieldValue<F[K]>;
};

// ────────────────────────────────────────────────────────────────────────────
// StoreValidatorIssue — Structured validation issue
// ────────────────────────────────────────────────────────────────────────────

/**
 * A single validation issue reported during store operations.
 */
export interface StoreValidatorIssue {
	/** Human-readable description of the validation failure. */
	message: string;
	/** Field name where the issue occurred. */
	path: string;
}

// ────────────────────────────────────────────────────────────────────────────
// StoreAccess — Persistence visibility
// ────────────────────────────────────────────────────────────────────────────

/** Explicit Unix permission bits for store persistence. */
export interface StorePermissionBits {
	/** Permission bits for the persisted store file (e.g. `0o600`). */
	file?: number | undefined;

	/** Permission bits for the store's parent directory (e.g. `0o700`). */
	directory?: number | undefined;
}

/**
 * Persistence visibility for store writes.
 *
 * - `"default"` or omitted uses the platform default for a new file and keeps
 *   an existing file's mode.
 * - `"private"` keeps the store owner-only on Unix (`0600` file, `0700` directory).
 * - An object lets advanced callers provide explicit Unix permission bits for
 *   group-readable or public non-secret stores without expanding the preset list.
 */
export type StoreAccess = "default" | "private" | StorePermissionBits;

// ────────────────────────────────────────────────────────────────────────────
// CreateStoreOptions — Factory configuration
// ────────────────────────────────────────────────────────────────────────────

/**
 * A file format other than JSON, from a parser package of your choice:
 * `{ extension: "toml", parse, stringify }`.
 */
export interface StoreFormat {
	/** The file's extension, without the dot: `name: "config"` with `"toml"` is `config.toml`. */
	readonly extension: string;
	/** Reads the file's text into an object of fields. */
	// oxlint-disable-next-line quality/no-unknown-returns -- A format's parse is the caller's own parser and may return any value; the store narrows the root and each declared field where it reads them.
	readonly parse: (text: string) => unknown;
	/**
	 * Writes an object of fields as the file's text, the reverse of `parse`: the declared fields that
	 * are set, and the keys the store does not declare as `parse` returned them.
	 */
	readonly stringify: (document: StoreFileObject) => string;
}

/**
 * Options for {@link createStore}.
 *
 * @typeParam F - The field definitions record (inferred via `const` generic).
 *
 * @example
 * ```ts
 * const store = createStore({
 *   dirPath: configDir("my-cli"),
 *   name: "config",
 *   fields: {
 *     theme: { type: "string", default: "light" },
 *     verbose: { type: "boolean", default: false },
 *     token: { type: "string" },
 *   },
 * });
 * ```
 */
export interface CreateStoreOptions<F extends FieldsDef> {
	/**
	 * Absolute directory path where the store JSON file is persisted.
	 *
	 * Use a path helper ({@link configDir}, {@link dataDir}, etc.) to resolve
	 * the platform-standard directory from an app name.
	 */
	dirPath: string;

	/**
	 * Store name used as the JSON filename in the directory.
	 *
	 * For example, `name: "auth"` produces `auth.json`. Must not contain path
	 * separators or the `.json` extension.
	 */
	name: string;

	/**
	 * The file's format: its extension, and how its text is read and written.
	 *
	 * @default JSON, in `<name>.json`
	 */
	format?: StoreFormat | undefined;

	/**
	 * Field definitions that declare the store's config schema.
	 *
	 * Each key maps to a {@link FieldDef}: either a core definition or a
	 * schema-backed definition. Core fields without `default` are optional;
	 * schema fields use the schema's exact output type.
	 */
	fields: F & JsonCompatibleFields<F>;

	/**
	 * What mutations do with persisted keys not present in `fields`.
	 *
	 * `read()` returns only the declared fields either way. When `false` (the
	 * default), `write`, `update`, and `patch` keep unknown keys in the file, so
	 * an older app version or another tool sharing the file never deletes
	 * fields it does not know. Set to `true` to drop them on the next mutation,
	 * and to write only declared keys of the state a mutation is given.
	 *
	 * @default false
	 */
	pruneUnknown?: boolean | undefined;

	/**
	 * Persistence visibility for store writes.
	 *
	 * Use `"private"` for config/state stores holding secrets (tokens, API keys)
	 * that should stay owner-only. On Unix this writes the file as `0600` and
	 * creates the parent directory as `0700`; on Windows it is not enforced
	 * because Windows uses ACLs instead of Unix permission bits.
	 *
	 * With `"default"`, a new file gets the platform default mode (`0666 & ~umask`
	 * on Unix) and a replaced file keeps its current mode, so a user's
	 * `chmod 600` survives writes.
	 *
	 * The only built-in presets are `"default"` and `"private"`. Advanced callers
	 * can pass explicit bits with `{ file, directory }` for group-readable or public
	 * non-secret stores. The file bits are enforced exactly on every write
	 * regardless of `umask`. Directory bits apply only when a write creates the
	 * directory; pre-existing directories are left untouched.
	 *
	 * @default "default"
	 * @example "private"
	 * @example { file: 0o600, directory: 0o700 }
	 */
	access?: StoreAccess | undefined;

	/**
	 * For a file that must not lose an update and must stay private, such as credentials.
	 *
	 * - Mutations lock with `withLock`: a lock is never taken from a process that may still
	 *   run, so a waiter fails with `LOCK` after `lockTimeout` instead.
	 * - A store file that is a symbolic link is refused with `PATH` by every operation, on every
	 *   platform.
	 * - On POSIX, an existing directory must be owned by the current user and not writable by
	 *   group or other users; otherwise reads and mutations fail with `PATH`, before any file is
	 *   read or created.
	 * - Implies `access: "private"`; any other `access` is a `DEFINITION` error.
	 *
	 * Every process that opens the file must set it: a default store still takes a lock over
	 * after 10 seconds.
	 *
	 * @default false
	 */
	strict?: boolean | undefined;

	/**
	 * Milliseconds a strict store's mutation waits for the lock before failing with `LOCK`.
	 * Ignored unless `strict` is set.
	 *
	 * @default 40000
	 */
	lockTimeout?: number | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// StoreMutationOptions — Per-call mutation options
// ────────────────────────────────────────────────────────────────────────────

/** Options for {@link Store.write}, {@link Store.update}, {@link Store.patch}, and {@link Store.reset}. */
export interface StoreMutationOptions {
	/**
	 * Stops a mutation that is still waiting, behind earlier mutations of the same file or for
	 * its lock: it rejects with `signal.reason` and changes nothing. Not observed once the
	 * mutation holds the lock.
	 */
	signal?: AbortSignal | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// StoreUpdater — Mutation callback
// ────────────────────────────────────────────────────────────────────────────

/**
 * Receives the validated current config, including defaults, core coercion,
 * and schema output, and returns an updated config. Invalid current state
 * rejects before this callback runs; use `write` or `patch` to initialize or repair it.
 *
 * Used by {@link Store.update}, which also validates the result before persistence.
 *
 * @example
 * ```ts
 * await store.update((current) => ({
 *   ...current,
 *   theme: "dark",
 * }));
 * ```
 */
export type StoreUpdater<TConfig> = (current: TConfig) => NoInfer<TConfig>;

// ────────────────────────────────────────────────────────────────────────────
// Store — Async object-store instance
// ────────────────────────────────────────────────────────────────────────────

/**
 * Result of {@link Store.readDocument} or {@link DocumentStore.readDocument},
 * distinguishing a missing file from a present-but-invalid document.
 */
export type StoreDocument<TConfig> =
	| { readonly status: "missing" }
	| { readonly status: "valid"; readonly config: TConfig }
	| { readonly status: "invalid"; readonly error: CrustStoreError; readonly reason: string };

/**
 * Options for {@link createDocumentStore}.
 */
export interface DocumentStoreOptions<F extends CoreFieldsDef> {
	/** Absolute directory path where the store JSON file is persisted. */
	dirPath: string;
	/** Store name used as the JSON filename in the directory (without `.json`). */
	name: string;
	/** Core field definitions. */
	fields: F;
	/** Persistence visibility for store writes. */
	access?: StoreAccess | undefined;
}

/**
 * A lightweight single-document store returned by {@link createDocumentStore},
 * without cross-process locking or Standard Schema support.
 */
export interface DocumentStore<TConfig> {
	/** Resolved absolute path to the store JSON file. */
	readonly path: string;
	/** Reads the persisted config, applying field defaults for missing keys. */
	read(): Promise<TConfig>;
	/** Reads and strictly validates the persisted document, reporting missing, valid, or invalid. */
	readDocument(): Promise<StoreDocument<TConfig>>;
	/** Atomically persists the full config object. */
	write(config: NoInfer<TConfig>): Promise<TConfig>;
	/** Removes the persisted config file. */
	reset(): Promise<void>;
}

/**
 * A typed async config store returned by {@link createStore}.
 *
 * Provides `read`, `write`, `update`, `patch`, and `reset` operations for a
 * single typed config object persisted as JSON on the local filesystem.
 * `write`, `update`, `patch`, and `reset` on the same file run one at a time in
 * call order, across store instances in one process, and hold an advisory lock
 * file (`<name>.json.lock`) across processes.
 *
 * @typeParam TConfig - The inferred config shape from field definitions.
 *
 * @example
 * ```ts
 * const store = createStore({
 *   dirPath: configDir("my-cli"),
 *   name: "config",
 *   fields: {
 *     theme: { type: "string", default: "light" },
 *     verbose: { type: "boolean", default: false },
 *   },
 * });
 *
 * const config = await store.read();
 * await store.write({ theme: "dark", verbose: true });
 * await store.update((c) => ({ ...c, theme: "dark" }));
 * await store.patch({ theme: "dark" });
 * await store.reset();
 * ```
 */
export interface Store<TConfig> {
	/**
	 * Reads the persisted config, applying field defaults for missing keys and
	 * returning successful schema output (including transforms) without writing.
	 *
	 * Always returns a value — fields with defaults are guaranteed present,
	 * fields without defaults may be `undefined`.
	 *
	 * When fields have `validate` functions, the merged config is validated
	 * after defaults are applied. Invalid persisted config fails loudly.
	 *
	 * @returns The effective config value.
	 * @throws {CrustStoreError} `PARSE` if persisted JSON is malformed or its root is not an object.
	 * @throws {CrustStoreError} `VALIDATION` if field validation fails.
	 * @throws {CrustStoreError} `IO` on filesystem read failures.
	 */
	read(): Promise<TConfig>;

	/**
	 * Reads and strictly validates the persisted document, reporting whether the file is
	 * missing, valid, or present-but-invalid (including `{}` when fields are missing,
	 * unknown or extra keys, non-object JSON such as `null`, malformed JSON, or a dangling link).
	 */
	readDocument(): Promise<StoreDocument<TConfig>>;

	/**
	 * Atomically persists the full config object.
	 *
	 * When fields have `validate` functions, the config is validated before
	 * persistence.
	 *
	 * @param config - The complete config to persist.
	 * @param options - {@link StoreMutationOptions}.
	 * @returns The persisted config, including schema transformations.
	 * @throws {CrustStoreError} `VALIDATION` if field validation fails.
	 * @throws {CrustStoreError} `IO` on filesystem write failures.
	 */
	write(config: NoInfer<TConfig>, options?: StoreMutationOptions): Promise<TConfig>;

	/**
	 * Reads and validates current config before calling the updater. Applies
	 * the updater, validates the result, and persists. Invalid current state
	 * rejects before the callback runs; use `write` or `patch` to initialize or repair.
	 *
	 * The read-modify-write runs after earlier mutations of the same file settle
	 * and under its cross-process lock, so concurrent updates keep each other's changes.
	 * The final file replacement is atomic.
	 *
	 * @param updater - Function receiving current config and returning updated config.
	 * @param options - {@link StoreMutationOptions}.
	 * @returns The persisted config, including schema transformations.
	 * @throws {CrustStoreError} `PARSE` if persisted JSON is malformed or its root is not an object.
	 * @throws {CrustStoreError} `VALIDATION` if field validation fails.
	 * @throws {CrustStoreError} `IO` on filesystem failures.
	 */
	update(updater: StoreUpdater<TConfig>, options?: StoreMutationOptions): Promise<TConfig>;

	/**
	 * Applies a partial update to the current config and persists.
	 *
	 * Only the provided keys are updated; everything else is preserved.
	 * Unlike {@link Store.update}, the current config has core defaults and coercion
	 * applied but has not undergone full field validation, allowing repairs. The
	 * merged result is validated before persistence. Explicit `undefined` is rejected
	 * for defaulted core fields; optional core fields and schema-owned optionality
	 * remain supported. Like {@link Store.update}, the read-modify-write is
	 * serialized and locked.
	 *
	 * @param partial - A partial subset of the config to merge in.
	 * @param options - {@link StoreMutationOptions}.
	 * @returns The persisted config, including schema transformations.
	 * @throws {CrustStoreError} `VALIDATION` if field validation fails.
	 * @throws {CrustStoreError} `PARSE` if persisted JSON is malformed or its root is not an object.
	 * @throws {CrustStoreError} `IO` on filesystem failures.
	 */
	patch(partial: Partial<NoInfer<TConfig>>, options?: StoreMutationOptions): Promise<TConfig>;

	/**
	 * Removes the persisted config file, returning the store to
	 * defaults-on-read behavior. On POSIX the directory is flushed before it resolves, so the
	 * reset survives a power loss.
	 *
	 * @param options - {@link StoreMutationOptions}.
	 * @throws {CrustStoreError} `IO` on filesystem deletion failures.
	 */
	reset(options?: StoreMutationOptions): Promise<void>;
}
