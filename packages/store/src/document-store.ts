// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Lightweight single-document store without locking or schemas
// ────────────────────────────────────────────────────────────────────────────

import { CrustStoreError } from "./errors.ts";
import {
	collectDocumentKeyIssues,
	copyCoreDefinition,
	expectedTypeMessage,
	invalidDocument,
	isDeepStrictEqual,
	isFieldValueResult,
	isStoreError,
	jsonInstabilityIssues,
	makeValidationError,
	normalizeStateTypes,
	outsideChoices,
	readUnstableTransformMessage,
	resolveWriteOptions,
} from "./fields.ts";
import type { FieldValidator } from "./fields.ts";
import { applyFieldDefaults, setDocumentValue } from "./merge.ts";
import { resolveStorePath } from "./path.ts";
import { deleteJson, MAX_FILE_BYTES, readJson, writeJson } from "./persistence.ts";
import type {
	CoreFieldsDef,
	DocumentStore,
	DocumentStoreOptions,
	InferStoreConfig,
	StoreDocument,
	StoreFileObject,
	StoreValidatorIssue,
} from "./types.ts";

function matchesOrReport(
	def: CoreFieldsDef[string],
	value: unknown,
	key: string,
	issues: Array<StoreValidatorIssue>,
): boolean {
	const matchesItem = (item: unknown) =>
		typeof item === def.type && (def.type !== "number" || Number.isFinite(item));
	const validType =
		def.array === true ? Array.isArray(value) && value.every(matchesItem) : matchesItem(value);
	if (!validType) {
		issues.push({ message: expectedTypeMessage(def), path: key });
		return false;
	}
	const choicesMessage = outsideChoices(def, value);
	if (choicesMessage !== undefined) {
		issues.push({ message: choicesMessage, path: key });
		return false;
	}
	return true;
}

/**
 * Creates a lightweight single-document store backed by a local JSON file,
 * without cross-process locking or Standard Schema validation.
 */
export function createDocumentStore<const F extends CoreFieldsDef>(
	options: DocumentStoreOptions<F>,
): DocumentStore<InferStoreConfig<F>> {
	const { dirPath, name, access } = options;
	const fields: CoreFieldsDef = Object.fromEntries(
		Object.entries(options.fields).map(([key, def]) => [key, copyCoreDefinition(def)]),
	);
	type Config = InferStoreConfig<F>;

	for (const [key, def] of Object.entries(fields)) {
		if (def.default !== undefined && outsideChoices(def, def.default) !== undefined) {
			throw new CrustStoreError("DEFINITION", `field "${key}" has a default outside its choices`);
		}
	}

	const filePath = resolveStorePath(dirPath, name);
	const writeOptions = resolveWriteOptions(access);

	async function validateCoreFields(
		mutableState: StoreFileObject,
		operation: "read" | "write",
		extraIssues: Array<StoreValidatorIssue> = [],
	): Promise<Config> {
		const issues: Array<StoreValidatorIssue> = [...extraIssues];

		for (const [key, def] of Object.entries(fields)) {
			const value = Object.hasOwn(mutableState, key) ? mutableState[key] : undefined;

			if (value === undefined) {
				if (def.default !== undefined) {
					issues.push({ message: expectedTypeMessage(def), path: key });
				}
				continue;
			}

			if (!matchesOrReport(def, value, key, issues)) {
				continue;
			}

			if (def.validate === undefined) {
				continue;
			}

			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Value passed matchesDeclaredType above.
			const validator = def.validate as FieldValidator;
			let result: Awaited<ReturnType<FieldValidator>>;
			try {
				result = await validator(value);
			} catch (error) {
				const message = error instanceof Error ? error.message : "Validation failed";
				issues.push({ message, path: key });
				continue;
			}

			if (result === undefined) {
				const changed = outsideChoices(def, value);
				if (changed !== undefined) {
					issues.push({ message: changed, path: key });
				}
				continue;
			}

			if (operation === "write" && isFieldValueResult(result)) {
				const transformed = result.value;
				if (!matchesOrReport(def, transformed, key, issues)) {
					continue;
				}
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

		if (operation === "write") {
			issues.push(...jsonInstabilityIssues(mutableState));
		}

		if (issues.length > 0) {
			throw makeValidationError(filePath, operation, issues);
		}
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Validated core fields match InferStoreConfig<F>.
		return mutableState as Config;
	}

	async function read(): Promise<Config> {
		const persisted = await readJson(filePath);
		const normalized = normalizeStateTypes(applyFieldDefaults(persisted, fields), fields);
		return validateCoreFields(normalized, "read");
	}

	async function readDocument(): Promise<StoreDocument<Config>> {
		let persisted: StoreFileObject | undefined;
		try {
			persisted = await readJson(filePath, undefined, { rejectDanglingSymlink: true });
		} catch (error) {
			if (isStoreError(error)) {
				return invalidDocument(error);
			}
			throw error;
		}
		if (persisted === undefined) {
			return { status: "missing" };
		}
		const keyIssues = collectDocumentKeyIssues(persisted, fields);
		const normalized = normalizeStateTypes(persisted, fields);
		try {
			const config = await validateCoreFields(normalized, "read", keyIssues);
			return { status: "valid", config };
		} catch (error) {
			if (isStoreError(error)) {
				return invalidDocument(error);
			}
			throw error;
		}
	}

	async function write(config: Config): Promise<Config> {
		const keyIssues = collectDocumentKeyIssues(config, fields);
		const normalized = normalizeStateTypes(config, fields);
		const validated = await validateCoreFields(normalized, "write", keyIssues);
		const json = `${JSON.stringify(validated, null, "\t")}\n`;
		if (Buffer.byteLength(json) > MAX_FILE_BYTES) {
			const issue = { message: "the file would be larger than 16 MiB", path: "" };
			throw new CrustStoreError(
				"VALIDATION",
				`Store validation failed (write) in ${filePath}: ${issue.message}`,
				{ path: filePath, operation: "write", issues: [issue] },
			);
		}
		await writeJson(filePath, json, writeOptions);
		return validated;
	}

	function reset(): Promise<void> {
		return deleteJson(filePath);
	}

	return { path: filePath, read, readDocument, write, reset };
}
