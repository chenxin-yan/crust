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
 * Reads only declared own keys. Clone defaults so callers cannot mutate the next read's values.
 * Locked mutations can restore undeclared keys with {@link withUnknownKeys}.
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
