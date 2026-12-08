// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — createStore factory and async object-store API
// ────────────────────────────────────────────────────────────────────────────

import { parseJsonText } from "@crustjs/utils/json";
import { tryCoerceNumber } from "@crustjs/utils/primitive";
import { normalizeStandardIssues } from "@crustjs/utils/schema";
import type { StandardSchema } from "@crustjs/utils/schema";

import { CrustStoreError } from "./errors.ts";
import type { ValidationErrorDetails } from "./errors.ts";
import { applyFieldDefaults, setDocumentValue } from "./merge.ts";
import { resolveStorePath } from "./path.ts";
import {
	deleteJson,
	MAX_FILE_BYTES,
	readJson,
	refuseDanglingLink,
	writeJson,
} from "./persistence.ts";
import type { WriteJsonOptions } from "./persistence.ts";
import { storeLock } from "./store-lock.ts";
import type { StoreCore, StoreLock } from "./store-lock.ts";
import type {
	CreateStoreOptions,
	FieldDef,
	FieldsDef,
	InferStoreConfig,
	LockedStore,
	Store,
	StoreFileObject,
	StoreReadResult,
	StoreValidatorIssue,
	ValueType,
} from "./types.ts";

const isDeepStrictEqual = (a: unknown, b: unknown): boolean =>
	process.getBuiltinModule("node:util").isDeepStrictEqual(a, b);

type FieldValidationResult = void | { value: unknown };
type FieldValidator = (value: unknown) => FieldValidationResult | Promise<FieldValidationResult>;

function makeSchemaValidator(schema: StandardSchema<unknown, unknown>): FieldValidator {
	return async (value) => {
		const result = await schema["~standard"].validate(value);
		if (result.issues) {
			const normalized = normalizeStandardIssues(result.issues);
			const messages = normalized.map((issue) =>
				issue.path ? `${issue.path}: ${issue.message}` : issue.message,
			);
			throw new Error(messages.join("; "));
		}
		return { value: result.value };
	};
}

/** Narrow a field validator return to the exact transform-result shape. */
function isFieldValueResult(
	result: Awaited<ReturnType<FieldValidator>>,
): result is { value: unknown } {
	return (
		typeof result === "object" &&
		result !== null &&
		Object.hasOwn(result, "value") &&
		Object.keys(result).length === 1
	);
}

/**
 * A copy of `def` with every property the store reads, its own or one its prototype answers for,
 * each read once and in this order: changing the caller's definition afterwards does not
 * reconfigure the store.
 */
function copyDefinition(def: FieldDef): FieldDef {
	const { schema, raw, type, array, default: fallback, required, validate, choices } = def;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each property is the caller's definition's own answer, read once; TypeScript cannot rebuild a `FieldDef` union member from properties read one by one, and a mix the store rejects must reach that check unchanged.
	return { schema, raw, type, array, default: fallback, required, validate, choices } as FieldDef;
}

function matchesDeclaredType(def: { type: ValueType; array?: true }, value: unknown): boolean {
	const matches = (item: unknown) => {
		return typeof item === def.type && (def.type !== "number" || Number.isFinite(item));
	};
	return def.array === true ? Array.isArray(value) && value.every(matches) : matches(value);
}

function expectedTypeMessage(def: { type: ValueType; array?: true }): string {
	return `Expected ${def.type}${def.array === true ? "[]" : ""}`;
}

/** The message for a value outside `choices`; never quotes the value, which may be a secret. */
function outsideChoices(
	def: { array?: true; choices?: ReadonlyArray<string> | undefined },
	value: unknown,
): string | undefined {
	const { choices } = def;
	if (choices === undefined) {
		return undefined;
	}
	const items = def.array === true && Array.isArray(value) ? value : [value];
	if (items.every((item) => typeof item === "string" && choices.includes(item))) {
		return undefined;
	}
	return `Expected one of: ${choices.join(", ")}`;
}

const BOOLEAN_TEXT: ReadonlyMap<string, boolean> = new Map([
	["true", true],
	["1", true],
	["false", false],
	["0", false],
]);

/** The text in a number or boolean field as its value; any other text stays a string. */
function coerceText(text: string, type: ValueType): string | number | boolean {
	if (type === "number") {
		return tryCoerceNumber(text) ?? text;
	}

	// Only the four spellings that say true or false: any other text stays a string, so the type check
	// rejects it, as a non-numeric string fails a number field. A typo must not read as false.
	if (type === "boolean") {
		return BOOLEAN_TEXT.get(text) ?? text;
	}

	return text;
}

/**
 * Re-validates a changed transform output once. This catches cross-type
 * transforms like `z.string().transform(Number)` whose output would fail the
 * schema on the next read.
 *
 * @returns The issue message when the next read would see a different value.
 */
async function readUnstableTransformMessage(
	validator: FieldValidator,
	transformed: unknown,
): Promise<string | undefined> {
	let recheck: Awaited<ReturnType<FieldValidator>>;
	try {
		recheck = await validator(transformed);
	} catch (error) {
		const message = error instanceof Error ? error.message : "re-validation failed";
		return `read-unstable transform: ${message}`;
	}

	// Recheck must accept the transformed value: either `void`
	// (validation-only contract) or `{ value }` that is
	// structurally stable under another round of the same
	// transform. Anything else means the next read would see a
	// different value than the one we'd persist now.
	if (
		recheck !== undefined &&
		(!isFieldValueResult(recheck) || !isDeepStrictEqual(recheck.value, transformed))
	) {
		return "read-unstable transform: output would be transformed again on re-read";
	}
	return undefined;
}

/**
 * Mutations promise to return exactly what the next read() sees, so any
 * value JSON serialization would alter (NaN/Infinity → null, -0 → 0,
 * array holes → null, dropped undefined object properties) is rejected.
 */
function jsonInstabilityIssues(document: StoreFileObject): Array<StoreValidatorIssue> {
	const issues: Array<StoreValidatorIssue> = [];
	for (const [key, value] of Object.entries(document)) {
		// Required fields are type-checked separately; optional undefined can be omitted.
		if (value === undefined) {
			continue;
		}
		try {
			// What JSON keeps of the value, which a structured clone would not show.
			if (isDeepStrictEqual(parseJsonText(JSON.stringify(value)), value)) {
				continue;
			}
		} catch {
			// Cycles and other serialization failures use the same typed error path.
		}
		issues.push({
			message:
				"value does not survive JSON serialization (cycles, NaN, Infinity, -0, sparse arrays, or undefined properties)",
			path: key,
		});
	}
	return issues;
}

// ────────────────────────────────────────────────────────────────────────────
// createStore — Public factory
// ────────────────────────────────────────────────────────────────────────────

/** `instanceof` alone narrows to `CrustStoreError<any>`. */
const isStoreError = (error: unknown): error is CrustStoreError => error instanceof CrustStoreError;

/**
 * Creates a typed async config store backed by a local JSON file.
 *
 * The store resolves its file path once at creation time from `dirPath` and
 * `name`. Core field definitions infer from `type`, `default` and `required`;
 * schema-backed fields use the Standard Schema's exact output type.
 *
 * Without a `lock` the store replaces the whole file: it has `read`, `safeRead`, `write` and
 * `reset`. With {@link fileLock} or {@link strictLock} it also changes parts of the file, with
 * `update` and `patch`.
 *
 * @typeParam F - Field definitions record (inferred via `const` generic).
 * @typeParam L - The lock, when one is passed (inferred from `lock`).
 * @param options - Store configuration options.
 * @returns A {@link Store}, or a {@link LockedStore} when `lock` is passed.
 * @throws {CrustStoreError} `PATH` if `dirPath` or `name` is invalid.
 * @throws {CrustStoreError} `DEFINITION` if a field mixes `schema` with `default`, `required` or
 *   `validate`, or `required` with `default`, a field's `default` is outside its `choices`, a
 *   strict lock is combined with a non-private `access`, or `lock` is not a lock of this package.
 *
 * @example
 * ```ts
 * import { createStore, configDir, fileLock } from "@crustjs/store";
 *
 * const store = createStore({
 *   dirPath: configDir("my-cli"),
 *   name: "config",
 *   fields: {
 *     theme: { type: "string", default: "light" },
 *     verbose: { type: "boolean", default: false },
 *     token: { type: "string" },
 *   },
 *   lock: fileLock(),
 * });
 *
 * const config = await store.read();
 * // → { theme: "light", verbose: false, token: undefined }
 *
 * await store.write({ theme: "dark", verbose: true, token: "abc" });
 * await store.update((c) => ({ ...c, theme: "light" }));
 * await store.patch({ theme: "solarized" });
 * await store.reset();
 * ```
 */
export function createStore<const F extends FieldsDef, L extends StoreLock | undefined = undefined>(
	// `lock` is optional in the options, and required of a caller whose types say the store is
	// locked: explicit type arguments must not promise `update` and `patch` without one.
	options: CreateStoreOptions<F, L> & ([L] extends [StoreLock] ? { lock: L } : unknown),
): [L] extends [StoreLock] ? LockedStore<InferStoreConfig<F>> : Store<InferStoreConfig<F>> {
	const { dirPath, name, access, format } = options;
	const lock = options.lock?.[storeLock];
	// Never left without the lock it was asked to take: a value this copy of the package cannot
	// read, such as a lock from another copy, would otherwise make a store that takes none.
	if (options.lock !== undefined && lock === undefined) {
		throw new CrustStoreError(
			"DEFINITION",
			'"lock" must be a fileLock() or strictLock() from the same copy of @crustjs/store as createStore',
		);
	}
	// A copy of each definition, so the validators below stay with the definitions they were made
	// for: changing the caller's `fields` afterwards does not reconfigure the store.
	const fields: FieldsDef = Object.fromEntries(
		Object.entries(options.fields).map(([key, def]) => [key, copyDefinition(def)]),
	);
	type Config = InferStoreConfig<F>;
	const validators = new Map<string, FieldValidator>();

	for (const [key, def] of Object.entries(fields)) {
		if (def.raw === true) {
			for (const option of [
				"schema",
				"type",
				"array",
				"default",
				"required",
				"validate",
				"choices",
			] as const) {
				if (def[option] !== undefined) {
					throw new CrustStoreError(
						"DEFINITION",
						`field "${key}" mixes "raw" with "${option}" — a raw field keeps the value as the file holds it`,
					);
				}
			}
			continue;
		}
		if (def.schema !== undefined) {
			for (const option of ["default", "required", "validate"] as const) {
				if (def[option] !== undefined) {
					throw new CrustStoreError(
						"DEFINITION",
						`field "${key}" mixes "schema" with "${option}" — the schema exclusively owns validation, transformation, defaults, and optionality`,
					);
				}
			}
			validators.set(key, makeSchemaValidator(def.schema));
			continue;
		}
		if (def.default !== undefined && def.required === true) {
			throw new CrustStoreError(
				"DEFINITION",
				`field "${key}" mixes "required" with "default" — a default already supplies the value`,
			);
		}
		if (def.default !== undefined && outsideChoices(def, def.default) !== undefined) {
			throw new CrustStoreError("DEFINITION", `field "${key}" has a default outside its choices`);
		}
		if (def.validate !== undefined) {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot relate a core field's `type` and `array` to its validator's parameter; the store keeps its own copy of each definition, and runFieldValidators calls the validator only with a defined value that matchesDeclaredType accepted for that definition.
			validators.set(key, def.validate as FieldValidator);
		}
	}

	// A strict lock's store creates its directory (0700) and file (0600) with private bits only.
	if (lock?.private === true && access !== undefined && access !== "private") {
		throw new CrustStoreError(
			"DEFINITION",
			`a store with a strict lock is always private: it cannot be combined with access ${JSON.stringify(access)}`,
		);
	}

	const filePath = resolveStorePath(dirPath, name, format?.extension);

	// Permission bits forwarded to every write (default → platform behavior).
	const writeOptions: WriteJsonOptions =
		access === "private" || lock?.private === true
			? { fileMode: 0o600, directoryMode: 0o700 }
			: access === undefined || access === "default"
				? {}
				: { fileMode: access.file, directoryMode: access.directory };

	function normalizeStateTypes(state: StoreFileObject): StoreFileObject {
		const normalized = { ...state };

		for (const [key, def] of Object.entries(fields)) {
			if (!Object.hasOwn(normalized, key)) {
				// A missing field named like an inherited member (`constructor`, `toString`,
				// `__proto__`) would expose that member; store it as own `undefined` instead.
				if (key in normalized) {
					setDocumentValue(normalized, key, undefined);
				}
				continue;
			}
			if (def.schema !== undefined || def.raw === true) {
				continue;
			}

			const value = normalized[key];
			if (value === undefined) {
				continue;
			}

			if (def.array === true && Array.isArray(value)) {
				const items: ReadonlyArray<unknown> = value;
				setDocumentValue(
					normalized,
					key,
					items.map((item) => (typeof item === "string" ? coerceText(item, def.type) : item)),
				);
				continue;
			}

			setDocumentValue(
				normalized,
				key,
				typeof value === "string" ? coerceText(value, def.type) : value,
			);
		}

		return normalized;
	}

	/**
	 * Checks `mutableState` against every field definition, applying the transforms the operation
	 * keeps, and returns it as the typed config. Throws `VALIDATION` with every issue found.
	 * Wrapped, so a field named `then` holding a function does not make the promise await it.
	 */
	async function runFieldValidators(
		mutableState: StoreFileObject,
		operation: ValidationErrorDetails["operation"],
	): Promise<{ readonly config: Config }> {
		const issues: Array<StoreValidatorIssue> = [];

		for (const [key, def] of Object.entries(fields)) {
			// A raw field keeps what the file holds; a mutation's JSON check still applies to it.
			if (def.raw === true) {
				continue;
			}
			const value = Object.hasOwn(mutableState, key) ? mutableState[key] : undefined;

			if (value === undefined && def.schema === undefined) {
				if (def.default !== undefined || def.required === true) {
					issues.push({ message: expectedTypeMessage(def), path: key });
				}
				continue;
			}

			if (value !== undefined && def.schema === undefined && !matchesDeclaredType(def, value)) {
				issues.push({ message: expectedTypeMessage(def), path: key });
				continue;
			}

			const choicesMessage = def.schema === undefined ? outsideChoices(def, value) : undefined;
			if (choicesMessage !== undefined) {
				issues.push({ message: choicesMessage, path: key });
				continue;
			}

			const validator = validators.get(key);
			if (!validator) {
				continue;
			}

			let result: Awaited<ReturnType<FieldValidator>>;
			try {
				result = await validator(value);
			} catch (error) {
				const message = error instanceof Error ? error.message : "Validation failed";
				issues.push({ message, path: key });
				continue;
			}

			// Validation-only: validator returned no transformed value. It may still have changed an
			// array in place, so the final array is checked against choices again.
			if (result === undefined) {
				const changed = def.schema === undefined ? outsideChoices(def, value) : undefined;
				if (changed !== undefined) {
					issues.push({ message: changed, path: key });
				}
				continue;
			}

			// Transform path: validator returned `{ value }`.
			if (isFieldValueResult(result)) {
				const transformed = result.value;

				// Schemas own their output, including coercion and nested defaults.
				// Core callback transforms remain mutation-only; reads never persist.
				if (operation === "read") {
					if (def.schema !== undefined) {
						setDocumentValue(mutableState, key, transformed);
					}
					continue;
				}

				// Core transforms must stay within the declared type; a wrong-typed
				// output would persist a value the next read() rejects.
				if (def.schema === undefined && !matchesDeclaredType(def, transformed)) {
					issues.push({ message: expectedTypeMessage(def), path: key });
					continue;
				}
				const transformedChoices =
					def.schema === undefined ? outsideChoices(def, transformed) : undefined;
				if (transformedChoices !== undefined) {
					issues.push({ message: transformedChoices, path: key });
					continue;
				}

				// Persist-time path: if the transform changed the value, re-validate
				// it. Compare structurally because Standard Schema parsers (e.g. Zod
				// arrays/objects) return fresh references even when contents are identical.
				if (!isDeepStrictEqual(transformed, value)) {
					const unstable = await readUnstableTransformMessage(validator, transformed);
					if (unstable !== undefined) {
						issues.push({ message: unstable, path: key });
						continue;
					}
					setDocumentValue(mutableState, key, transformed);
				}
			}
		}

		if (operation !== "read") {
			issues.push(...jsonInstabilityIssues(mutableState));
		}

		if (issues.length > 0) {
			const lines = issues.map((i) => `  - ${i.path}: ${i.message}`);
			const message = `Store validation failed (${operation}) in ${filePath}\n${lines.join("\n")}`;

			throw new CrustStoreError("VALIDATION", message, {
				path: filePath,
				operation,
				issues,
			});
		}
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The declared fields were normalized and checked using their definitions; optional fields may be absent, and schema fields use the schema's successful output. TypeScript cannot infer that mapped config from the runtime loop.
		return { config: mutableState as Config };
	}

	function readPersisted(): Promise<StoreFileObject | undefined> {
		return readJson(filePath, format);
	}

	/** The declared fields of a persisted object, with defaults and core coercion applied. */
	function toDocument(persisted: StoreFileObject | undefined): StoreFileObject {
		return normalizeStateTypes(applyFieldDefaults(persisted, fields));
	}

	async function read(): Promise<Config> {
		await lock?.beforeRead?.(filePath);
		return (await runFieldValidators(toDocument(await readPersisted()), "read")).config;
	}

	async function safeRead(): Promise<StoreReadResult<Config>> {
		try {
			await lock?.beforeRead?.(filePath);
			const persisted = await readPersisted();
			if (persisted === undefined) {
				await refuseDanglingLink(filePath);
				return { status: "missing" };
			}
			const { config } = await runFieldValidators(toDocument(persisted), "read");
			return { status: "valid", config };
		} catch (error) {
			if (isStoreError(error)) {
				return { status: "invalid", error };
			}
			throw error;
		}
	}

	async function persist(
		config: Readonly<Partial<Config>>,
		operation: Exclude<ValidationErrorDetails["operation"], "read">,
		prune: boolean,
		arrange?: (normalized: StoreFileObject) => StoreFileObject,
	): Promise<Config> {
		// A caller past the types may pass undeclared keys; pruned, they are not written.
		const normalized = normalizeStateTypes(
			prune
				? Object.fromEntries(Object.entries(config).filter(([key]) => Object.hasOwn(fields, key)))
				: config,
		);
		const { config: validated } = await runFieldValidators(normalized, operation);
		const output = arrange === undefined ? normalized : arrange(normalized);
		const json =
			format === undefined
				? `${JSON.stringify(output, null, "\t")}\n`
				: // An unset field is not in the file: a format need not skip `undefined` as JSON does.
					format.stringify(
						Object.fromEntries(Object.entries(output).filter(([, value]) => value !== undefined)),
					);
		// Refused here, so a mutation never leaves a file the next read() rejects.
		if (Buffer.byteLength(json) > MAX_FILE_BYTES) {
			const issue = { message: "the file would be larger than 16 MiB", path: "" };
			throw new CrustStoreError(
				"VALIDATION",
				`Store validation failed (${operation}) in ${filePath}: ${issue.message}`,
				{ path: filePath, operation, issues: [issue] },
			);
		}
		await writeJson(filePath, json, writeOptions);
		return validated;
	}

	if (lock === undefined) {
		// The whole file, replaced or removed in one step: of two writers, the last wins.
		const store: Store<Config> = {
			filePath,
			read,
			safeRead,
			write: (config) => persist(config, "write", true),
			reset: () => deleteJson(filePath),
		};
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Without a lock, `L` is `undefined` and the return type is `Store`; TypeScript does not resolve the conditional type from the runtime check.
		return store as ReturnType<typeof createStore<F, L>>;
	}

	const core: StoreCore<Config> = {
		filePath,
		fields,
		pruneUnknown: options.pruneUnknown === true,
		directoryMode: writeOptions.directoryMode,
		readPersisted,
		toDocument,
		validate: runFieldValidators,
		persist,
	};
	// A LockedStore is a Store too, so it fits the return type whichever way `L` resolves.
	const store: LockedStore<Config> = { filePath, read, safeRead, ...lock.mutations(core) };
	return store;
}
