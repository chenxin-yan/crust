// ────────────────────────────────────────────────────────────────────────────
// @crustjs/store — Field-based defaults application
// ────────────────────────────────────────────────────────────────────────────

import type { FieldsDef, StoreFileObject } from "./types.ts";

/**
 * Sets an own enumerable data property. Plain assignment would invoke the
 * inherited `__proto__` setter instead of storing a `__proto__` field.
 */
export function setDocumentValue(
	document: StoreFileObject,
	key: string,
	value: StoreFileObject[string],
): void {
	Object.defineProperty(document, key, {
		value,
		writable: true,
		enumerable: true,
		configurable: true,
	});
}

/**
 * Applies field defaults to a persisted store object.
 *
 * For each field defined in `fields`:
 * - If `persisted` has the key as an own property, the persisted value is used.
 * - If the key is missing and the field has a `default`, the default is used.
 *   Defaults are deep-copied to prevent shared nested mutation.
 * - If the key is missing and no default exists, the field is omitted
 *   (typed as `T | undefined` in the output).
 *
 * Keys in `persisted` that are not defined in `fields` are left out; mutations
 * carry them over with {@link withUnknownKeys}.
 *
 * @param persisted - Parsed JSON from disk, or `undefined` if no file exists.
 * @param fields    - Store field definitions.
 * @returns A new object with field defaults applied.
 */
export function applyFieldDefaults(
	persisted: Readonly<StoreFileObject> | undefined,
	fields: FieldsDef,
): StoreFileObject {
	const result: StoreFileObject = {};

	for (const [key, def] of Object.entries(fields)) {
		if (persisted && Object.hasOwn(persisted, key)) {
			setDocumentValue(result, key, persisted[key]);
		} else if (def.default !== undefined) {
			setDocumentValue(result, key, structuredClone(def.default));
		}
		// else: no persisted value and no default → key not set (field is T | undefined)
	}

	return result;
}

/**
 * Returns `document` plus the keys of `persisted` that `fields` does not define,
 * so a store definition that lacks a field (an older app version, another tool)
 * never deletes it. Keys already in `document` win.
 */
export function withUnknownKeys(
	document: Readonly<StoreFileObject>,
	persisted: Readonly<StoreFileObject> | undefined,
	fields: FieldsDef,
): StoreFileObject {
	const result: StoreFileObject = { ...document };
	if (persisted === undefined) {
		return result;
	}
	for (const [key, value] of Object.entries(persisted)) {
		if (!Object.hasOwn(fields, key) && !Object.hasOwn(result, key)) {
			setDocumentValue(result, key, value);
		}
	}
	return result;
}

/**
 * Returns `document` with the keys `persisted` holds first, in the file's order, then the
 * others in their order, so a write never reorders the file a person may have arranged.
 */
export function inFileOrder(
	document: Readonly<StoreFileObject>,
	persisted: Readonly<StoreFileObject> | undefined,
): StoreFileObject {
	const result: StoreFileObject = {};
	for (const key of [...Object.keys(persisted ?? {}), ...Object.keys(document)]) {
		if (Object.hasOwn(document, key) && !Object.hasOwn(result, key)) {
			setDocumentValue(result, key, document[key]);
		}
	}
	return result;
}
