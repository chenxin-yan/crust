import { readFileSync } from "node:fs";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

type JsonPath = Array<string | number>;

/** Follows object keys and array indexes into a JSON document; a step that is not there ends at `undefined`. */
function jsonAt(document: JsonValue | undefined, path: JsonPath): JsonValue | undefined {
	let value = document;
	for (const key of path) {
		if (typeof value !== "object" || value === null) {
			return undefined;
		}
		if (isJsonObject(value)) {
			value = value[key];
		} else {
			value = typeof key === "number" ? value[key] : undefined;
		}
	}
	return value;
}

function mismatch(expected: string, path: JsonPath, found: JsonValue | undefined): Error {
	const where = path.length === 0 ? "the document root" : path.join(".");
	return new Error(`Expected ${expected} at ${where}, found ${JSON.stringify(found)}`);
}

/** The JSON object at `path` in `document`, or an error that names the path. */
export function jsonObject(document: JsonValue | undefined, ...path: JsonPath): JsonObject {
	const value = jsonAt(document, path);
	if (!isJsonObject(value)) {
		throw mismatch("a JSON object", path, value);
	}
	return value;
}

/** The array at `path` in `document`, or an error that names the path. */
export function jsonArray(
	document: JsonValue | undefined,
	...path: JsonPath
): ReadonlyArray<JsonValue> {
	const value = jsonAt(document, path);
	if (typeof value !== "object" || value === null || isJsonObject(value)) {
		throw mismatch("an array", path, value);
	}
	return value;
}

/** The string at `path` in `document`, or an error that names the path. */
export function jsonString(document: JsonValue | undefined, ...path: JsonPath): string {
	const value = jsonAt(document, path);
	if (typeof value !== "string") {
		throw mismatch("a string", path, value);
	}
	return value;
}

/** The JSON object a file holds. */
export function readJsonObject(path: string): JsonObject {
	return jsonObject(parseJsonText(readFileSync(path, "utf8")));
}
