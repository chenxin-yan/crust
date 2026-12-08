// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Public type contracts
// ────────────────────────────────────────────────────────────────────────────

import type { BaseValueType, JsonCompatible } from "@crustjs/utils/json";
import type { InferOutput, StandardSchema } from "@crustjs/utils/schema";

import type { CrustStoreError } from "./errors.ts";
import type { StoreLock } from "./store-lock.ts";

// ────────────────────────────────────────────────────────────────────────────
// Primitive type vocabulary
// ────────────────────────────────────────────────────────────────────────────

/** Supported type literals for store fields. */
export type FieldType = BaseValueType;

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
	required?: never;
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
	required?: never;
	validate?: never;
	choices?: never;
}

/**
 * Defines a single field in a store's config schema.
 *
 * Core definitions are discriminated by `type` and `array`; one without `default` is optional
 * unless it is `required`. Schema-backed definitions use a `schema` key and cannot mix schema
 * semantics with `default`, `required` or `validate`. A raw definition, `{ raw: true }`, keeps the value as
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
export type FieldDef =
	| OptionalOrRequired<StringFieldDef>
	| OptionalOrRequired<NumberFieldDef>
	| OptionalOrRequired<BooleanFieldDef>
	| OptionalOrRequired<StringArrayFieldDef>
	| OptionalOrRequired<NumberArrayFieldDef>
	| OptionalOrRequired<BooleanArrayFieldDef>
	| SchemaFieldDef
	| RawFieldDef;

/** A core definition as it is written: `required`, or free to take a `default`, never both. */
type OptionalOrRequired<D> =
	| (D & { required?: undefined })
	| (D & {
			/**
			 * The file must hold the field: a file without it is invalid, and so is leaving it out
			 * of a mutation. Its type has no `undefined`. Not with `default`, which already supplies
			 * a value.
			 */
			required: true;
			default?: never;
	  });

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
 * - **array** → `primitive[]` (or `primitive[] | undefined` if neither defaulted nor required)
 * - **has default, or required** → `primitive` (guaranteed present)
 * - **neither** → `primitive | undefined` (optional)
 */
type InferFieldValue<F extends FieldDef> = F extends { raw: true }
	? unknown
	: F extends { schema: infer S extends StandardSchema }
		? InferOutput<S>
		: F extends { type: FieldType }
			? F extends { array: true }
				? F extends { default: ReadonlyArray<ResolvePrimitive<F["type"]>> } | { required: true }
					? Array<FieldItem<F>>
					: Array<FieldItem<F>> | undefined
				: F extends { default: ResolvePrimitive<F["type"]> } | { required: true }
					? FieldItem<F>
					: FieldItem<F> | undefined
			: never;

/** Resolves a primitive type literal to its corresponding TypeScript type. */
type ResolvePrimitive<T extends BaseValueType> = T extends "string"
	? string
	: T extends "number"
		? number
		: T extends "boolean"
			? boolean
			: never;

/** A core field's value, or one item of an array field: its `choices` union when declared. */
type FieldItem<F extends { type: FieldType }> = F extends {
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
	/**
	 * The file's extension, without the dot: `name: "config"` with `"toml"` is `config.toml`. A file
	 * name ending in `.lock` or `.lock.recover` is refused: it is another store's lock file.
	 */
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
 * @typeParam L - The lock, when one is passed (inferred from `lock`).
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
export type CreateStoreOptions<
	F extends FieldsDef,
	L extends StoreLock | undefined = undefined,
> = StoreOptions<F, L> & ByLock<L, { lock: L }, unknown>;

/**
 * `Locked` when `L` is surely a lock; `Unlocked` when it is `undefined`, or a lock that may be
 * absent. It asks whether a part of `L` is `undefined`, not whether `undefined` fits `L`: without
 * `strictNullChecks` that is true of every type.
 */
export type ByLock<L, Locked, Unlocked> = [L extends undefined ? true : never] extends [never]
	? Locked
	: Unlocked;

// @public The store page's type table reads this by name; nothing imports it.
/** The options of {@link createStore}, each documented; {@link CreateStoreOptions} adds that `lock` is required of a store typed as locked. */
export interface StoreOptions<F extends FieldsDef, L extends StoreLock | undefined = undefined> {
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
	 * schema-backed definition. Core fields without `default` are optional unless
	 * `required`; schema fields use the schema's exact output type.
	 */
	fields: F & JsonCompatibleFields<F>;

	/**
	 * What lets several processes change parts of the file: {@link fileLock} or
	 * {@link strictLock}, imported and passed here. With one, the store gains `update` and
	 * `patch`, its mutations run one at a time and hold the lock, and they keep the keys the
	 * file holds that `fields` does not declare.
	 *
	 * Without one, the store only replaces the whole file: `write` and `reset` are atomic and
	 * need no lock, the last writer wins, and a write keeps no undeclared key.
	 *
	 * @default none
	 */
	lock?: L;

	/**
	 * What the mutations of a store with a `lock` do with persisted keys not present in `fields`.
	 *
	 * `read()` returns only the declared fields either way. When `false` (the
	 * default), `write`, `update`, and `patch` keep unknown keys in the file, so
	 * an older app version or another tool sharing the file never deletes
	 * fields it does not know. Set to `true` to drop them on the next mutation,
	 * and to write only declared keys of the state a mutation is given. A store
	 * without a `lock` always writes only its declared keys, so it takes no `pruneUnknown`.
	 *
	 * @default false
	 */
	// By each part of `L`, so options that may hold a lock may set it.
	pruneUnknown?: (L extends undefined ? never : boolean) | undefined;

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
	 * A store with a {@link strictLock} is always private: any other `access` is a
	 * `DEFINITION` error.
	 *
	 * @default "default"
	 * @example "private"
	 * @example { file: 0o600, directory: 0o700 }
	 */
	access?: StoreAccess | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// StoreMutationOptions — Per-call mutation options
// ────────────────────────────────────────────────────────────────────────────

/** Options for the mutations of a {@link LockedStore}. */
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
 * Used by {@link LockedStore.update}, which also validates the result before persistence.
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
 * What {@link Store.safeRead} found: no file, a valid one with its config, or a file that could
 * not be read as one with the error that says why.
 */
export type StoreReadResult<TConfig> =
	| { readonly status: "missing" }
	| { readonly status: "valid"; readonly config: TConfig }
	| { readonly status: "invalid"; readonly error: CrustStoreError };

/**
 * A typed async config store returned by {@link createStore}.
 *
 * Provides `read`, `safeRead`, `write`, and `reset` for a single typed config object persisted
 * on the local filesystem. `write` and `reset` replace or remove the whole file atomically, so
 * they need no lock: of two writers, the last wins. Pass a `lock` to {@link createStore} for a
 * {@link LockedStore}, which changes parts of the file.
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
 * await store.reset();
 * ```
 */
export interface Store<TConfig> {
	/** Absolute path of the store's file, resolved from `dirPath` and `name`. */
	readonly filePath: string;

	/**
	 * Reads the persisted config, applying field defaults for missing keys and
	 * returning successful schema output (including transforms) without writing.
	 *
	 * Fields with defaults are guaranteed present; fields that are neither defaulted nor
	 * `required` may be `undefined`. No file reads as the defaults, which a store with a
	 * `required` field rejects with `VALIDATION`: use {@link Store.safeRead} to tell the two apart.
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
	 * {@link Store.read}, reporting what it found instead of throwing for it:
	 *
	 * - `missing`: nothing is at the path.
	 * - `valid`: there is a file and `read()` accepts it; `config` is what `read()` returns.
	 * - `invalid`: there is a file and `read()` rejects it, or the path cannot be read (a link to
	 *   nothing, a directory, no permission); `error` is the `CrustStoreError` that says why.
	 *
	 * @throws What is not a `CrustStoreError`, as `read()` does.
	 */
	safeRead(): Promise<StoreReadResult<TConfig>>;

	/**
	 * Atomically replaces the file with the full config object, written with only its declared keys.
	 *
	 * When fields have `validate` functions, the config is validated before
	 * persistence.
	 *
	 * @param config - The complete config to persist.
	 * @returns The persisted config, including schema transformations.
	 * @throws {CrustStoreError} `VALIDATION` if field validation fails.
	 * @throws {CrustStoreError} `IO` on filesystem write failures.
	 */
	write(config: NoInfer<TConfig>): Promise<TConfig>;

	/**
	 * Removes the persisted config file, returning the store to
	 * defaults-on-read behavior. On POSIX the directory is flushed before it resolves, so the
	 * reset survives a power loss.
	 *
	 * @throws {CrustStoreError} `IO` on filesystem deletion failures.
	 */
	reset(): Promise<void>;
}

/**
 * The store {@link createStore} returns when it is given a `lock`: a {@link Store} that also
 * changes parts of the file with `update` and `patch`.
 *
 * `write`, `update`, `patch`, and `reset` on the same file run one at a time in
 * call order, across store instances in one process, and hold the lock across processes.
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
 *   lock: fileLock(),
 * });
 *
 * await store.update((c) => ({ ...c, theme: "dark" }));
 * await store.patch({ verbose: true });
 * ```
 */
export interface LockedStore<TConfig> extends Store<TConfig> {
	/**
	 * Atomically persists the full config object, keeping the keys the file holds that `fields`
	 * does not declare unless the store has `pruneUnknown`.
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
	 * Unlike {@link LockedStore.update}, the current config has core defaults and coercion
	 * applied but has not undergone full field validation, allowing repairs. The
	 * merged result is validated before persistence. Explicit `undefined` is rejected
	 * for defaulted and `required` core fields; optional core fields and schema-owned optionality
	 * remain supported. Like {@link LockedStore.update}, the read-modify-write is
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
