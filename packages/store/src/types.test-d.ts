// Compile-time contracts, enforced by check:types (not vp test).

import type { StandardSchema } from "@crustjs/utils/schema";
import { z } from "zod";

import { lockedFile, strictFile } from "./file.ts";
import type { CrustStoreError, FieldType, StoreValidationErrorDetails } from "./index.ts";
import { withLock } from "./lock.ts";
import type { LockOptions } from "./lock.ts";
import { fileLock, strictLock } from "./locked-store.ts";
import type { StoreLock } from "./store-lock.ts";
import { createStore } from "./store.ts";
import type {
	CreateStoreOptions,
	FieldsDef,
	InferStoreConfig,
	LockedStore,
	Store,
	StoreFileObject,
	StoreReadResult,
} from "./types.ts";

// ────────────────────────────────────────────────────────────────────────────
// Type-level helpers
// ────────────────────────────────────────────────────────────────────────────

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

/** A schema of the given output: only its type is read. */
declare function schemaOf<Output>(): StandardSchema<unknown, Output>;

// ────────────────────────────────────────────────────────────────────────────
// InferStoreConfig
// ────────────────────────────────────────────────────────────────────────────

{
	// InferStoreConfig
	{
		// should infer types from field definitions with defaults
		type Fields = {
			readonly theme: { readonly type: "string"; readonly default: "light" };
			readonly verbose: {
				readonly type: "boolean";
				readonly default: false;
			};
			readonly retries: { readonly type: "number"; readonly default: 3 };
		};
		type Config = InferStoreConfig<Fields>;

		// Fields with defaults resolve to their primitive type (guaranteed)
		type _Theme = Expect<Equal<Config["theme"], string>>;
		type _Verbose = Expect<Equal<Config["verbose"], boolean>>;
		type _Retries = Expect<Equal<Config["retries"], number>>;
	}

	{
		// should infer optional fields as T | undefined
		type Fields = {
			readonly theme: { readonly type: "string"; readonly default: "light" };
			readonly token: { readonly type: "string" };
		};
		type Config = InferStoreConfig<Fields>;

		// token has no default → string | undefined
		type _Token = Expect<Equal<Config["token"], string | undefined>>;
	}

	{
		// should infer array fields
		type Fields = {
			readonly tags: {
				readonly type: "string";
				readonly array: true;
				readonly default: ReadonlyArray<string>;
			};
			readonly ids: { readonly type: "number"; readonly array: true };
		};
		type Config = InferStoreConfig<Fields>;

		// tags has array default → string[] (guaranteed)
		// ids has no default → number[] | undefined
		type _Tags = Expect<Equal<Config["tags"], Array<string>>>;
		type _Ids = Expect<Equal<Config["ids"], Array<number> | undefined>>;
	}

	{
		// uses the exact Standard Schema output type
		const fields = {
			withDefault: { schema: z.string().default("x") },
			optional: { schema: z.string().optional() },
			required: { schema: z.string() },
		} as const satisfies FieldsDef;

		type Config = InferStoreConfig<typeof fields>;
		type _WithDefault = Expect<Equal<Config["withDefault"], string>>;
		type _Optional = Expect<Equal<Config["optional"], string | undefined>>;
		type _Required = Expect<Equal<Config["required"], string>>;
	}
}

// ────────────────────────────────────────────────────────────────────────────
// FieldDef
// ────────────────────────────────────────────────────────────────────────────

{
	// FieldDef
	{
		// accepts schemas that output structurally JSON-compatible named interfaces
		interface Payload {
			name: string;
			nested: { enabled: boolean };
		}
		const schema = schemaOf<Payload>();
		const fields = { payload: { schema } } as const satisfies FieldsDef;
		const _options: CreateStoreOptions<typeof fields> = {
			dirPath: "/tmp",
			name: "named-json",
			fields,
		};

		const dateSchema = schemaOf<{ createdAt: Date }>();
		const invalidFields = { payload: { schema: dateSchema } } as const satisfies FieldsDef;
		const _invalidOptions: CreateStoreOptions<typeof invalidFields> = {
			dirPath: "/tmp",
			name: "non-json",
			// @ts-expect-error -- schema outputs remain recursively constrained to JSON data
			fields: invalidFields,
		};

		// A widened FieldsDef is checked member by member: its schema member outputs `unknown`.
		const widened: FieldsDef = { theme: { type: "string" } };
		const _widenedOptions: CreateStoreOptions<FieldsDef> = {
			dirPath: "/tmp",
			name: "widened",
			// @ts-expect-error -- a widened field may be a schema whose output is not JSON data
			fields: widened,
		};

		// The rejection names the problem instead of collapsing to `never`.
		type _Brand = Expect<
			Equal<
				CreateStoreOptions<typeof invalidFields>["fields"]["payload"]["FIX_JSON_OUTPUT"],
				"store schema output must be JSON data: objects, arrays, strings, finite numbers, booleans, or null (not Date, Map, Set, bigint, functions, or undefined outside optional properties)"
			>
		>;
	}

	{
		// infers schema output from validate() when the optional `types` member is omitted
		const omitted = {
			"~standard": {
				version: 1 as const,
				vendor: "d",
				validate: (value: unknown) => ({ value: Number(value) }),
			},
		};
		const asyncWithFailure = {
			"~standard": {
				version: 1 as const,
				vendor: "d",
				validate: async (value: unknown) =>
					typeof value === "string" ? { value } : { issues: [{ message: "expected string" }] },
			},
		};
		// explicit phantom types win over the validate() return type
		const annotated: {
			readonly "~standard": {
				readonly version: 1;
				readonly vendor: string;
				readonly validate: (value: unknown) => { value: string };
				readonly types?: { readonly input: unknown; readonly output: "a" | "b" };
			};
		} = {
			"~standard": { version: 1, vendor: "d", validate: (value) => ({ value: String(value) }) },
		};
		const fields = {
			omitted: { schema: omitted },
			asyncWithFailure: { schema: asyncWithFailure },
			annotated: { schema: annotated },
			// phantom precedence holds per member of a schema union
			mixed: { schema: Math.random() < 0.5 ? annotated : omitted },
		} satisfies FieldsDef;
		type Config = InferStoreConfig<typeof fields>;
		type _Omitted = Expect<Equal<Config["omitted"], number>>;
		type _AsyncWithFailure = Expect<Equal<Config["asyncWithFailure"], string>>;
		type _Annotated = Expect<Equal<Config["annotated"], "a" | "b">>;
		type _Mixed = Expect<Equal<Config["mixed"], "a" | "b" | number>>;
	}

	{
		// Undefined phantom types fall back to validate(), including in schema unions.
		const requiredUndefined = {
			"~standard": {
				version: 1 as const,
				vendor: "d",
				types: undefined,
				validate: (_value: unknown) => ({ value: new Date() }),
			},
		};
		const optionalUndefined: {
			"~standard": {
				version: 1;
				vendor: string;
				types?: undefined;
				validate: (value: unknown) => Promise<{ value: Date }>;
			};
		} = {
			"~standard": {
				version: 1,
				vendor: "d",
				validate: async (_value) => ({ value: new Date() }),
			},
		};
		const numberSchema = {
			"~standard": {
				version: 1 as const,
				vendor: "d",
				validate: (value: unknown) => ({ value: Number(value) }),
			},
		};
		const fields = {
			requiredUndefined: { schema: requiredUndefined },
			optionalUndefined: { schema: optionalUndefined },
			mixedRequired: { schema: Math.random() < 0.5 ? requiredUndefined : numberSchema },
			mixedOptional: { schema: Math.random() < 0.5 ? optionalUndefined : numberSchema },
		} satisfies FieldsDef;
		type Config = InferStoreConfig<typeof fields>;
		type _RequiredUndefined = Expect<Equal<Config["requiredUndefined"], Date>>;
		type _OptionalUndefined = Expect<Equal<Config["optionalUndefined"], Date>>;
		type _MixedRequired = Expect<Equal<Config["mixedRequired"], Date | number>>;
		type _MixedOptional = Expect<Equal<Config["mixedOptional"], Date | number>>;
		const _options: CreateStoreOptions<typeof fields> = {
			dirPath: "/tmp",
			name: "undefined-phantom",
			fields: {
				// @ts-expect-error -- Date outputs require the JSON compatibility brand
				requiredUndefined: fields.requiredUndefined,
				// @ts-expect-error -- optional undefined phantom types also fall back
				optionalUndefined: fields.optionalUndefined,
				// @ts-expect-error -- unions must retain their non-JSON output member
				mixedRequired: fields.mixedRequired,
				// @ts-expect-error -- optional undefined phantom types also retain union members
				mixedOptional: fields.mixedOptional,
			},
		};
	}

	{
		// rejects mixing schema with core value options
		const _fields: FieldsDef = {
			// @ts-expect-error — schema exclusively owns defaults
			withDefault: { schema: z.string(), default: "x" },
			// @ts-expect-error — schema exclusively owns validation
			withValidate: { schema: z.string(), validate: () => {} },
		};
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Locked stores, mutation options, and withLock
// ────────────────────────────────────────────────────────────────────────────

{
	const fields = { n: { type: "number", default: 0 } } as const satisfies FieldsDef;
	const store = createStore({
		dirPath: "/tmp",
		name: "n",
		fields,
		lock: strictLock({ timeoutMs: 1000 }),
	});
	const signal = new AbortController().signal;

	// every mutation takes an optional signal
	void store.write({ n: 1 }, { signal });
	void store.update((current) => current, { signal });
	void store.patch({ n: 1 }, { signal });
	void store.reset({ signal });
	void store.reset();
	// @ts-expect-error -- read() is never locked, so it takes no signal
	void store.read({ signal });
	// @ts-expect-error -- a lock is a value to import, not a switch
	createStore({ dirPath: "/tmp", name: "n", fields, lock: true });
	// @ts-expect-error -- a strict lock's only option is its timeout
	strictLock({ signal });

	// a store with either lock is a LockedStore, and a Store wherever one is asked for
	type Config = InferStoreConfig<typeof fields>;
	type _Strict = Expect<Equal<typeof store, LockedStore<Config>>>;
	const file = createStore({ dirPath: "/tmp", name: "n", fields, lock: fileLock() });
	type _File = Expect<Equal<typeof file, LockedStore<Config>>>;
	const _asStore: Store<Config> = file;
	void createStore({ dirPath: "/tmp", name: "n", fields, lock: fileLock(), pruneUnknown: true });

	// withLock returns what its callback resolves to
	const locked = withLock("/tmp/key", async () => 1, { signal, timeoutMs: 1000 });
	type _Locked = Expect<Equal<typeof locked, Promise<number>>>;
	const _options: LockOptions = {};
}

// ────────────────────────────────────────────────────────────────────────────
// choices
// ────────────────────────────────────────────────────────────────────────────

{
	const store = createStore({
		dirPath: "/tmp",
		name: "c",
		fields: {
			region: { type: "string", choices: ["us", "eu"] },
			mode: { type: "string", choices: ["a", "b"], default: "a" },
			tags: { type: "string", array: true, choices: ["x", "y"] },
		},
		lock: fileLock(),
	});
	type Config = Awaited<ReturnType<typeof store.read>>;
	type _Region = Expect<Equal<Config["region"], "us" | "eu" | undefined>>;
	type _Mode = Expect<Equal<Config["mode"], "a" | "b">>;
	type _Tags = Expect<Equal<Config["tags"], Array<"x" | "y"> | undefined>>;
	// @ts-expect-error -- a value outside choices
	void store.patch({ region: "mars" });
	// @ts-expect-error -- choices are for string fields only
	createStore({ dirPath: "/tmp", name: "c", fields: { n: { type: "number", choices: ["1"] } } });
}

{
	// A raw field reads as `unknown` and takes any value or `undefined` in a mutation.
	const store = createStore({
		dirPath: "/tmp",
		name: "raw",
		fields: { extra: { raw: true } },
		lock: fileLock(),
	});
	type Config = Awaited<ReturnType<typeof store.read>>;
	type _Extra = Expect<Equal<Config["extra"], unknown>>;
	void store.patch({ extra: { nested: [1, "two"] } });
	void store.patch({ extra: undefined });

	// A raw field takes no other key.
	const schema = schemaOf<string>();
	// @ts-expect-error -- raw with a core type
	const _withType: FieldsDef = { extra: { raw: true, type: "string" } };
	// @ts-expect-error -- raw with a schema
	const _withSchema: FieldsDef = { extra: { raw: true, schema } };
	// @ts-expect-error -- raw with a default
	const _withDefault: FieldsDef = { extra: { raw: true, default: "x" } };
	// @ts-expect-error -- raw with a validator
	const _withValidate: FieldsDef = { extra: { raw: true, validate: () => {} } };
}

// ────────────────────────────────────────────────────────────────────────────
// A store without a lock, required fields, and safeRead
// ────────────────────────────────────────────────────────────────────────────

{
	const fields = {
		mode: { type: "string", choices: ["on", "off"], required: true },
		tags: { type: "string", array: true, required: true },
		note: { type: "string" },
	} as const satisfies FieldsDef;
	const store = createStore({ dirPath: "/tmp", name: "plain", fields });
	type Config = InferStoreConfig<typeof fields>;
	type _Plain = Expect<Equal<typeof store, Store<Config>>>;

	// a required field is never undefined, read or written
	type _Mode = Expect<Equal<Config["mode"], "on" | "off">>;
	type _Tags = Expect<Equal<Config["tags"], Array<string>>>;
	type _Note = Expect<Equal<Config["note"], string | undefined>>;
	void store.write({ mode: "on", tags: [], note: undefined });
	// @ts-expect-error -- a required field cannot be left undefined
	void store.write({ mode: undefined, tags: [], note: undefined });

	// safeRead reports what read() would return
	type _Safe = Expect<Equal<Awaited<ReturnType<typeof store.safeRead>>, StoreReadResult<Config>>>;

	// changing part of the file takes a lock
	// @ts-expect-error -- update needs a lock
	void store.update((current) => current);
	// @ts-expect-error -- patch needs a lock
	void store.patch({ note: "x" });
	// @ts-expect-error -- nothing waits without a lock, so there is no signal to stop it
	void store.write({ mode: "on", tags: [], note: undefined }, { signal: AbortSignal.abort() });
	// @ts-expect-error -- a store without a lock keeps no unknown keys to prune
	createStore({ dirPath: "/tmp", name: "plain", fields, pruneUnknown: true });

	// a store typed as locked must be given its lock
	// @ts-expect-error -- typed for a lock, given none
	createStore<typeof fields, StoreLock>({ dirPath: "/tmp", name: "plain", fields });
	// @ts-expect-error -- options typed for a lock must hold one
	const _lockless: CreateStoreOptions<typeof fields, StoreLock> = {
		dirPath: "/tmp",
		name: "plain",
		fields,
	};
	// and options typed for a lock that hold one make a locked store
	const typed: CreateStoreOptions<typeof fields, StoreLock> = {
		dirPath: "/tmp",
		name: "plain",
		fields,
		lock: fileLock(),
	};
	void createStore(typed).patch({ note: "x" });
	const untyped: CreateStoreOptions<typeof fields> = { dirPath: "/tmp", name: "plain", fields };
	void createStore(untyped).write({ mode: "on", tags: [], note: undefined });
	// either of them, chosen at run time, makes a store with what both have
	const chosen = createStore(Math.random() < 0.5 ? typed : untyped);
	type _Chosen = Expect<Equal<typeof chosen, Store<Config>>>;

	// a lock that may be absent gives only what every store has
	const maybe: StoreLock | undefined = undefined;
	const either = createStore({ dirPath: "/tmp", name: "plain", fields, lock: maybe });
	type _Either = Expect<Equal<typeof either, Store<Config>>>;

	// @ts-expect-error -- a default already supplies the value of a required field
	const _both: FieldsDef = { mode: { type: "string", required: true, default: "on" } };
	const _bothArray: FieldsDef = {
		// @ts-expect-error -- as for an array field
		tags: { type: "string", array: true, required: true, default: [] },
	};
	// a validator is still typed by its field, required or not
	const _validated: FieldsDef = {
		port: { type: "number", required: true, validate: (value) => void value.toFixed() },
		tags: { type: "string", array: true, validate: (value) => void value.join() },
	};
	// @ts-expect-error -- a schema owns its own optionality
	const _schemaRequired: FieldsDef = { port: { schema: schemaOf<number>(), required: true } };
	// @ts-expect-error -- a raw field takes no other key
	const _rawRequired: FieldsDef = { extra: { raw: true, required: true } };
}

// ────────────────────────────────────────────────────────────────────────────
// lockedFile and strictFile
// ────────────────────────────────────────────────────────────────────────────

{
	// @ts-expect-error -- the factory is the lock: a locked file takes no lock value
	lockedFile({ dirPath: "/tmp", name: "n", lock: fileLock() });
	// Also past excess-property checks: a lock in an options object would otherwise be ignored.
	const lockOptions = { dirPath: "/tmp", name: "n", lock: strictLock() };
	// @ts-expect-error -- a locked file takes no lock value
	lockedFile(lockOptions);
	// @ts-expect-error -- a strict file takes no lock value
	strictFile(lockOptions);
	// @ts-expect-error -- only a strict file waits with a timeout
	lockedFile({ dirPath: "/tmp", name: "n", timeoutMs: 1 });
	strictFile({ dirPath: "/tmp", name: "n", timeoutMs: 1 });
	const file = lockedFile({ dirPath: "/tmp", name: "n" });
	const patched = file.patch({ theme: "dark", legacy: undefined });
	type _Patched = Expect<Equal<typeof patched, Promise<void>>>;
	// @ts-expect-error -- patch takes the keys to set; a callback goes to update
	void file.patch(() => ({ theme: "dark" }));
	const updated = file.update((current) => {
		type _Current = Expect<Equal<typeof current, StoreFileObject | undefined>>;
		return current === undefined ? undefined : { ...current, count: 1 };
	});
	type _Updated = Expect<Equal<typeof updated, Promise<void>>>;
	// @ts-expect-error -- update takes a callback; the keys to set go to patch
	void file.update({ theme: "dark" });
	// @ts-expect-error -- the next document is computed under the lock, not awaited
	void file.update(async (current) => current);
	type _Read = Expect<Equal<ReturnType<typeof file.read>, Promise<StoreFileObject | undefined>>>;
}

// ────────────────────────────────────────────────────────────────────────────
// Exported type names
// ────────────────────────────────────────────────────────────────────────────

{
	type _FieldType = Expect<Equal<FieldType, "string" | "number" | "boolean">>;
	type _ValidationDetails = Expect<
		Equal<StoreValidationErrorDetails, CrustStoreError<"VALIDATION">["details"]>
	>;
}
