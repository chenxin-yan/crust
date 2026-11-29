// Read-only traversal and local `$ref` resolution shared by `api --list` / `--spec` and the
// operation model; the `$refs` print format stays in api-command.ts.
import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import type { SpecDocument } from "./api-command.ts";

export const METHODS = [
	"get",
	"put",
	"post",
	"delete",
	"options",
	"head",
	"patch",
	"trace",
] as const;

/**
 * The value a local `$ref`'s JSON Pointer fragment (`#/...`, URI-encoded or not) points to
 * in `spec`, or `undefined`, also for other fragments such as `#anchor`.
 */
export function refTarget(spec: SpecDocument, ref: string): JsonValue | undefined {
	const keys = pointerKeys(ref);
	if (keys === undefined) {
		return undefined;
	}
	let target: JsonValue | undefined = spec;
	for (const key of keys) {
		target = childValue(target, key);
	}
	return target;
}

/** The value of a JSON object's own `key`, or of the array index `key`; else `undefined`. */
export function childValue(value: JsonValue | undefined, key: string): JsonValue | undefined {
	if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) {
		return undefined;
	}
	// An array's own keys are its indices and `length`, which is no JSON Pointer token.
	return isJsonObject(value) ? value[key] : key === "length" ? undefined : value[Number(key)];
}

/** The keys a local `$ref`'s JSON Pointer fragment walks from the document root, or `undefined` for another fragment. */
export function pointerKeys(ref: string): Array<string> | undefined {
	let pointer: string;
	try {
		pointer = decodeURIComponent(ref.slice(1));
	} catch {
		return undefined;
	}
	if (pointer !== "" && !pointer.startsWith("/")) {
		return undefined;
	}
	return pointer
		.split("/")
		.slice(1)
		.map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

/** A Path Item with its own local `$ref`s (e.g. to `components.pathItems`) followed; sibling keys win. */
export function pathItem(spec: SpecDocument, item: JsonObject): JsonObject {
	let current = item;
	const seen = new Set<string>();
	for (
		let ref = current.$ref;
		typeof ref === "string" && ref.startsWith("#") && !seen.has(ref);
		ref = current.$ref
	) {
		seen.add(ref);
		const target = refTarget(spec, ref);
		if (target === undefined || !isJsonObject(target)) {
			break;
		}
		const { $ref: _ref, ...siblings } = current;
		current = { ...target, ...siblings };
	}
	return current;
}

export interface RawOperation {
	readonly method: (typeof METHODS)[number];
	readonly path: string;
	readonly operation: JsonObject;
	/** The path item's shared `parameters`. */
	readonly shared: JsonValue | undefined;
}

export function rawOperations(spec: SpecDocument): Array<RawOperation> {
	return Object.entries(specPaths(spec)).flatMap(([path, item]) => {
		if (!path.startsWith("/") || !isJsonObject(item)) {
			return [];
		}
		const resolved = pathItem(spec, item);
		return METHODS.flatMap((method) => {
			const operation = resolved[method];
			return operation !== undefined && isJsonObject(operation)
				? [{ method, path, operation, shared: resolved.parameters }]
				: [];
		});
	});
}

/** The document's `paths`; none when it has no `paths` object. */
export function specPaths(spec: SpecDocument): JsonObject {
	const { paths } = spec;
	return paths !== undefined && isJsonObject(paths) ? paths : {};
}

export function isLocalRef(ref: unknown): ref is string {
	return typeof ref === "string" && ref.startsWith("#");
}

/** `value` with its local `$ref` chain followed, stopping at a cycle or a dangling `$ref`. */
export function deref(spec: SpecDocument, value: JsonValue | undefined): JsonValue | undefined {
	const seen = new Set<string>();
	for (;;) {
		const ref = value !== undefined && isJsonObject(value) ? value.$ref : undefined;
		if (!isLocalRef(ref) || seen.has(ref)) {
			return value;
		}
		seen.add(ref);
		const target = refTarget(spec, ref);
		if (target === undefined) {
			return value;
		}
		value = target;
	}
}

function parameterList(parameters: JsonValue | undefined): ReadonlyArray<JsonValue> {
	// A JSON value that is an object but no JSON object is an array.
	return typeof parameters === "object" && parameters !== null && !isJsonObject(parameters)
		? parameters
		: [];
}

/** The path item's `parameters`, minus those the operation redefines (same `name` and `in`), then the operation's. */
export function mergeParameters(
	spec: SpecDocument,
	shared: JsonValue | undefined,
	own: JsonValue | undefined,
): Array<JsonValue> {
	const key = (parameter: JsonValue): string | undefined => {
		const resolved = deref(spec, parameter);
		if (resolved === undefined || !isJsonObject(resolved)) {
			return undefined;
		}
		const { name, in: location } = resolved;
		return typeof name === "string" && typeof location === "string"
			? JSON.stringify([location, name])
			: undefined;
	};
	const redefined = new Set(parameterList(own).map(key));
	return [
		...parameterList(shared).filter((parameter) => {
			const id = key(parameter);
			return id === undefined || !redefined.has(id);
		}),
		...parameterList(own),
	];
}
