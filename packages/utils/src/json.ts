/** Supported primitive type literals shared by Crust packages. */
export type BaseValueType = "string" | "number" | "boolean";

/** Any value representable in a JSON document. */
export type JsonValue = string | number | boolean | null | ReadonlyArray<JsonValue> | JsonObject;

export interface JsonObject {
	[key: string]: JsonValue;
}

/**
 * Preserve a type when all of its properties are recursively JSON-compatible.
 * An optional property may hold `undefined`, which serializes as an absent key.
 */
export type JsonCompatible<T> = T extends JsonValue
	? T
	: T extends (...arguments_: Array<never>) => void
		? never
		: T extends ReadonlyArray<unknown>
			? { [K in keyof T]: JsonCompatible<T[K]> }
			: T extends object
				? {
						[K in keyof T]:
							| JsonCompatible<T[K]>
							// oxlint-disable-next-line typescript/no-empty-object-type -- `{} extends Pick<T, K>` tests that `K` is optional; the repo names this `{}` `NoKeys` in core, which utils cannot import, and another spelling of `{}` would only hide it.
							| ({} extends Pick<T, K> ? undefined : never);
					}
				: never;

/**
 * The key of an Error's own details as JSON data, such as an HTTP status, for output that presents
 * errors as data (`json()` prints them as `details` beside the message of an error that is not a
 * `CrustError`). Opt-in, so no field of another library's error, which may hold a credential, is
 * printed. A registered symbol: an error set it with any copy of this package.
 */
export const errorDetails: unique symbol = /* @__PURE__ */ Symbol.for("crustjs.error.details");

/** Whether a value is a publishable error code: 1–64 ASCII word, dot or dash characters, starting with a letter. */
export function isErrorCode(value: unknown): boolean {
	return typeof value === "string" && /^[A-Za-z][\w.-]{0,63}$/.test(value);
}

/**
 * An Error's `code` when it is an identifier-like string (Node's `ENOENT`, an application's
 * `NOT_FOUND`), which `json()` and MCP print beside the message. The shape is all that is
 * checked: such a code is published whatever library set it. Any other value, and a `code`
 * that throws when read, is no code.
 */
export function errorCode(error: Error): string | undefined {
	try {
		const { code } = error as Error & { readonly code?: unknown };
		return typeof code === "string" && isErrorCode(code) ? code : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Parse JSON text into a typed value. Without a reviver `JSON.parse` returns only JSON values,
 * which its `any` return type hides, so this is the one place that states it. Nothing is
 * copied or walked: use it where `JSON.parse` was, and check the fields you read afterwards.
 * Throws the `SyntaxError` that `JSON.parse` throws.
 */
export function parseJsonText(text: string): JsonValue {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript types `JSON.parse` as `any`; without a reviver it returns only JSON values.
	return JSON.parse(text) as JsonValue;
}

/** Narrow a JSON value to an object (not array/scalar/null); a missing value is none. */
export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrow a value to an array that holds only strings. */
export function isStringArray(value: unknown): value is Array<string> {
	if (!Array.isArray(value)) {
		return false;
	}
	// A loop, not `every`, which skips the holes of a sparse array.
	for (const item of value) {
		if (typeof item !== "string") {
			return false;
		}
	}
	return true;
}

/** An object literal or `Object.create(null)`: not an array, a class instance or a function. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- the guard checks only the prototype; a plain object's own values are whatever the caller put there, and callers read them by key.
export function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function isJsonPrimitive(value: unknown): value is string | number | boolean | null {
	return (
		value === null ||
		typeof value === "string" ||
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value))
	);
}

function isObject(value: unknown): value is object {
	return typeof value === "object" && value !== null;
}

/** `path` extended by an object key, as JavaScript would write it: `.name` or `["a b"]`. */
function keyPath(path: string, key: string): string {
	return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

/**
 * What {@link parseJsonValue} throws for a value that is not JSON data. A `TypeError`, told apart
 * from one a getter in the value throws, which is passed on as thrown.
 */
export class JsonValueError extends TypeError {}

/**
 * Detached copy of a value `JSON.stringify` round-trips without loss, reading each
 * property once so getters cannot change between validation and serialization.
 * Accepts finite numbers, strings, booleans, `null`, dense plain arrays of such,
 * and plain or null-prototype objects whose own keys are all enumerable strings
 * (copied as plain objects; `__proto__` stays an own key). An object property holding
 * `undefined` is left out of the copy, as `JSON.stringify` leaves it out. Throws a
 * {@link JsonValueError} naming where the value sits (`items[3].createdAt: Not a plain object`) on
 * `undefined` elsewhere, functions (including `toJSON` hooks, which never run), symbols,
 * BigInt, `NaN`, class instances (`Date`, `Map`, `URL`, Array subclasses, …), array
 * holes, non-index array keys, symbol or non-enumerable keys, and cycles; an error a getter
 * throws is passed on. `-0` is kept because `JSON.parse` yields it for client input; results
 * reject it when serialized.
 */
export function parseJsonValue(value: unknown): JsonValue {
	// `copies` maps each object to its finished copy, or `undefined` while it is being copied:
	// an object referenced twice reuses one capture, and reaching an in-progress object is a cycle.
	const copies = new Map<object, JsonValue | undefined>();
	// An explicit stack, so nesting as deep as `JSON.parse` returns is copied.
	const frames: Array<CopyFrame> = [];
	// The copy of `item` at `path` when it is a primitive or an object finished before. An object
	// first reached is validated and pushed onto `frames` to be read, and `null` stands for its copy.
	const enter = (item: unknown, path: string, key: string): JsonValue => {
		const fail = (reason: string) =>
			new JsonValueError(path === "" ? reason : `${path.replace(/^\./, "")}: ${reason}`);
		if (isJsonPrimitive(item)) {
			return item;
		}
		if (!isObject(item)) {
			throw fail("Not JSON data");
		}
		if (copies.has(item)) {
			const copy = copies.get(item);
			if (copy === undefined) {
				throw fail("Cycle");
			}
			return copy;
		}
		if (Object.getOwnPropertySymbols(item).length > 0) {
			throw fail("Symbol key");
		}
		const proto: unknown = Object.getPrototypeOf(item);
		const names = Object.getOwnPropertyNames(item);
		let copy: CopyFrame["copy"] = [];
		if (Array.isArray(item)) {
			// Holes serialize as `null` and named keys are dropped: require exactly the indices plus `length`.
			if (proto !== Array.prototype || names.length !== item.length + 1) {
				throw fail("Not a dense plain array");
			}
			if (!names.every((name, index) => name === "length" || name === String(index))) {
				throw fail("Array hole");
			}
			names.pop();
		} else {
			if (proto !== Object.prototype && proto !== null) {
				throw fail("Not a plain object");
			}
			// Non-enumerable keys are dropped.
			if (!names.every((name) => Object.prototype.propertyIsEnumerable.call(item, name))) {
				throw fail("Non-enumerable key");
			}
			// A null prototype, so a `__proto__` name stays an own key.
			copy = {};
			Object.setPrototypeOf(copy, null);
		}
		copies.set(item, undefined);
		// Capture the validated names even if a getter hides a later property.
		frames.push({ value: item, path, key, names: names.toReversed(), copy, fail });
		return null;
	};
	let result = enter(value, "", "");
	for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
		const { value: source, path, names, copy } = frame;
		let key = names.pop();
		if (key === undefined) {
			frames.pop();
			key = frame.key;
			if (
				(Array.isArray(source) && Array.isArray(copy) && source.length !== copy.length) ||
				Reflect.ownKeys(source).some((name) => !Object.hasOwn(copy, name))
			) {
				throw frame.fail("Properties added during capture");
			}
			// `fromEntries` defines own properties, so a `__proto__` key cannot set the prototype.
			result = Array.isArray(copy)
				? copy
				: Object.fromEntries(
						Object.entries(copy).filter(
							(entry): entry is [string, JsonValue] => entry[1] !== undefined,
						),
					);
			copies.set(source, result);
		} else {
			// oxlint-disable-next-line quality/no-reflect-get -- Read each previously validated name once without assuming an index signature or re-enumerating keys after user getters run.
			const item: unknown = Reflect.get(source, key);
			if (item === undefined && !Array.isArray(copy)) {
				copy[key] = undefined;
				continue;
			}
			const depth = frames.length;
			result = enter(item, Array.isArray(copy) ? `${path}[${key}]` : keyPath(path, key), key);
			if (frames.length > depth) {
				continue;
			}
		}
		// `result` is the copy of the value under `key` in the object on top.
		const target = frames.at(-1)?.copy;
		if (Array.isArray(target)) {
			target.push(result);
		} else if (target !== undefined) {
			target[key] = result;
		}
	}
	return result;
}

/** What {@link stringifyJsonValue} returns. */
interface JsonValueText {
	/** The detached copy `text` was written from. */
	readonly value: JsonValue;
	readonly text: string;
}

/**
 * JSON text for `value`, indented by `space` as `JSON.stringify` indents, and the detached copy
 * it was written from. The value is copied with {@link parseJsonValue} first and throws what it
 * throws; a `-0` anywhere throws `TypeError("-0 does not survive JSON")`, since `JSON.stringify`
 * would write it as `0`.
 */
export function stringifyJsonValue(value: unknown, space?: number): JsonValueText {
	const copy = parseJsonValue(value);
	const text = JSON.stringify(
		copy,
		(_key, item: unknown) => {
			if (Object.is(item, -0)) {
				throw new TypeError("-0 does not survive JSON");
			}
			return item;
		},
		space,
	);
	return { value: copy, text };
}

/** An object {@link parseJsonValue} is copying. */
interface CopyFrame {
	readonly value: object;
	/** Where `value` sits, `""` for the root. */
	readonly path: string;
	/** The name `value` is copied under in the frame below. */
	readonly key: string;
	/** Own names still to read, the next last. */
	readonly names: Array<string>;
	/** The copy so far: an array's items, or an object's properties with `undefined` kept. */
	readonly copy: Array<JsonValue> | Record<string, JsonValue | undefined>;
	/** The error for `value`, naming where it sits. */
	readonly fail: (reason: string) => JsonValueError;
}
