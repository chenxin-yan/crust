// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Shared core field normalization and validation helpers
// ────────────────────────────────────────────────────────────────────────────

import { tryCoerceNumber } from "@crustjs/utils/primitive";

import { CrustStoreError } from "./errors.ts";
import type { ValidationErrorDetails } from "./errors.ts";
import { setDocumentValue } from "./merge.ts";
import type { WriteJsonOptions } from "./persistence.ts";
import type {
	CoreFieldDef,
	FieldDef,
	FieldsDef,
	StoreAccess,
	StoreDocument,
	StoreFileObject,
	StoreValidatorIssue,
	ValueType,
} from "./types.ts";

export function isStoreError(error: unknown): error is CrustStoreError {
	return error instanceof CrustStoreError;
}

export function invalidDocument<T>(error: CrustStoreError): StoreDocument<T> {
	return { status: "invalid", error, reason: error.message };
}

export function copyCoreDefinition(def: CoreFieldDef): CoreFieldDef {
	const { type, array, default: fallback, validate, choices } = def;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Copies each CoreFieldDef property once into a fresh object.
	return { type, array, default: fallback, validate, choices } as CoreFieldDef;
}

export type FieldValidationResult = void | { value: unknown };
export type FieldValidator = (
	value: unknown,
) => FieldValidationResult | Promise<FieldValidationResult>;

/** Narrow a field validator return to the exact transform-result shape. */
export function isFieldValueResult(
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
export function copyDefinition(def: FieldDef): FieldDef {
	const { schema, raw, type, array, default: fallback, validate, choices } = def;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Each property is the caller's definition's own answer, read once; TypeScript cannot rebuild a `FieldDef` union member from properties read one by one, and a mix the store rejects must reach that check unchanged.
	return { schema, raw, type, array, default: fallback, validate, choices } as FieldDef;
}

export function matchesDeclaredType(
	def: { type: ValueType; array?: true },
	value: unknown,
): boolean {
	const matches = (item: unknown) => {
		return typeof item === def.type && (def.type !== "number" || Number.isFinite(item));
	};
	return def.array === true ? Array.isArray(value) && value.every(matches) : matches(value);
}

export function expectedTypeMessage(def: { type: ValueType; array?: true }): string {
	return `Expected ${def.type}${def.array === true ? "[]" : ""}`;
}

/** The message for a value outside `choices`; never quotes the value, which may be a secret. */
export function outsideChoices(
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
export function coerceText(text: string, type: ValueType): string | number | boolean {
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

export function normalizeStateTypes(state: StoreFileObject, fields: FieldsDef): StoreFileObject {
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

export function resolveWriteOptions(
	access: StoreAccess | undefined,
	strict?: boolean,
): WriteJsonOptions {
	if (access === "private" || strict === true) {
		return { fileMode: 0o600, directoryMode: 0o700 };
	}
	if (access === undefined || access === "default") {
		return {};
	}
	return { fileMode: access.file, directoryMode: access.directory };
}

/**
 * Checks a persisted object for strict document completeness: rejects any key not
 * declared in `fields` (unknown or extra keys) and any core/raw field absent from `persisted`.
 */
export function collectDocumentKeyIssues(
	persisted: StoreFileObject,
	fields: FieldsDef,
): Array<StoreValidatorIssue> {
	const issues: Array<StoreValidatorIssue> = [];
	for (const key of Object.keys(persisted)) {
		if (!Object.hasOwn(fields, key)) {
			issues.push({ message: `Unexpected key "${key}"`, path: key });
		}
	}
	for (const [key, def] of Object.entries(fields)) {
		if (def.schema !== undefined) {
			continue;
		}
		if (!Object.hasOwn(persisted, key) || persisted[key] === undefined) {
			issues.push({
				message: def.raw === true ? "Missing required field" : expectedTypeMessage(def),
				path: key,
			});
		}
	}
	return issues;
}

export function makeValidationError(
	filePath: string,
	operation: ValidationErrorDetails["operation"],
	issues: ReadonlyArray<StoreValidatorIssue>,
): CrustStoreError {
	const lines = issues.map((i) => `  - ${i.path}: ${i.message}`);
	const message = `Store validation failed (${operation}) in ${filePath}\n${lines.join("\n")}`;
	return new CrustStoreError("VALIDATION", message, {
		path: filePath,
		operation,
		issues,
	});
}
