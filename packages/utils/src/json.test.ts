import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vite-plus/test";

import {
	errorCode,
	errorDetails,
	isJsonObject,
	isPlainObject,
	isStringArray,
	JsonValueError,
	parseJsonText,
	parseJsonValue,
	stringifyJsonValue,
} from "./json.ts";

describe("parseJsonValue", () => {
	it("leaves out object properties holding undefined, as JSON.stringify does", () => {
		const value = { prompt: "enabled", editor: undefined, nested: [{ a: undefined, b: 1 }] };

		const copy = parseJsonValue(value);

		expect(copy).toEqual({ prompt: "enabled", nested: [{ b: 1 }] });
		if (!isJsonObject(copy)) {
			throw new Error("Expected the copy to be an object");
		}
		expect(Object.keys(copy)).toEqual(["prompt", "nested"]);
		expect(JSON.stringify(copy)).toBe(JSON.stringify(value));
	});

	it.each([
		["an undefined array element", { items: [1, undefined] }, "items[1]: Not JSON data"],
		[
			"a class instance",
			{ items: [{}, {}, {}, { createdAt: new Date(0) }] },
			"items[3].createdAt: Not a plain object",
		],
		["a function", { "a b": { run() {} } }, '["a b"].run: Not JSON data'],
		["a value at the root", new Map(), "Not a plain object"],
	])("names where %s sits", (_label, value, message) => {
		expect(() => parseJsonValue(value)).toThrow(new JsonValueError(message));
		expect(() => parseJsonValue(value)).toThrow(JsonValueError);
	});

	it("names a cycle where it closes", () => {
		const list: Array<unknown> = [];
		const value = { list };
		list.push(value);

		expect(() => parseJsonValue(value)).toThrow(new TypeError("list[0]: Cycle"));
	});

	it("copies an object referenced twice without a cycle once", () => {
		const shared = { n: 1 };

		const copy = parseJsonValue({ a: shared, b: [shared] });

		expect(copy).toEqual({ a: { n: 1 }, b: [{ n: 1 }] });
		if (!isJsonObject(copy) || !Array.isArray(copy.b)) {
			throw new Error("Expected the copy to keep its shape");
		}
		expect(copy.b[0]).toBe(copy.a);
		expect(copy.a).not.toBe(shared);
	});

	it("keeps an own __proto__ key an own key", () => {
		const copy = parseJsonValue(parseJsonText('{"__proto__":{"polluted":true}}'));

		expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
		expect(isJsonObject(copy) && Object.hasOwn(copy, "__proto__")).toBe(true);
		expect(JSON.stringify(copy)).toBe('{"__proto__":{"polluted":true}}');
	});

	it("refuses an array hole", () => {
		// oxlint-disable-next-line no-sparse-arrays -- a hole is under test.
		expect(() => parseJsonValue({ items: [1, , 3] })).toThrow(
			new TypeError("items: Not a dense plain array"),
		);
	});

	it("copies nesting deeper than a recursive copy survives", () => {
		const depth = 50_000;
		const value = parseJsonText(`${"[".repeat(depth)}${"]".repeat(depth)}`);

		let copy = parseJsonValue(value);
		let given: unknown = value;
		let levels = 0;
		// Walked level by level, since a recursive comparison would overflow the stack too.
		while (Array.isArray(copy) && Array.isArray(given) && copy !== given) {
			levels += 1;
			copy = copy[0] ?? null;
			given = given[0];
		}
		expect([levels, copy, given]).toEqual([depth, null, undefined]);
	});
});

describe("stringifyJsonValue", () => {
	it("writes JSON text, indented by space", () => {
		const value = { a: [1, "x", null], b: undefined };

		expect(stringifyJsonValue(value).text).toBe('{"a":[1,"x",null]}');
		expect(stringifyJsonValue(value, 2).text).toBe(JSON.stringify(value, undefined, 2));
	});

	it("returns the copy its text was written from, reading each property once", () => {
		let reads = 0;
		const value = {
			get n() {
				reads += 1;
				return reads;
			},
		};

		const { value: copy, text } = stringifyJsonValue(value);

		expect([copy, text, reads]).toEqual([{ n: 1 }, '{"n":1}', 1]);
	});

	it.each([
		["-0", -0],
		["a nested -0", { a: [1, { b: -0 }] }],
	])("throws on %s, which JSON.stringify writes as 0", (_label, value) => {
		expect(() => stringifyJsonValue(value)).toThrow(new TypeError("-0 does not survive JSON"));
	});

	it("throws what parseJsonValue throws", () => {
		expect(() => stringifyJsonValue({ at: new Date(0) })).toThrow(
			new TypeError("at: Not a plain object"),
		);
	});
});

describe("isPlainObject", () => {
	it("accepts an object literal and Object.create(null) only", () => {
		expect([{}, Object.create(null)].map(isPlainObject)).toEqual([true, true]);
		// The last is an object literal from another realm, whose prototype is that realm's.
		expect(
			[[], new URL("file:///"), null, new Date(0), new Map(), runInNewContext("({})")].map(
				isPlainObject,
			),
		).toEqual([false, false, false, false, false, false]);
	});
});

describe("isStringArray", () => {
	it("accepts only an array whose every item is a string", () => {
		expect([[], ["a", "b"]].map(isStringArray)).toEqual([true, true]);
		// The last is an array with a hole, which reads as `undefined`.
		expect(
			[["a", 1], "a", { 0: "a", length: 1 }, undefined, Array<string>(1)].map(isStringArray),
		).toEqual([false, false, false, false, false]);
	});
});

describe("parseJsonText", () => {
	it("returns what JSON.parse returns, without walking or copying it", () => {
		// `1e400` overflows to Infinity and the nesting is deeper than a recursive copy survives.
		const deep = `${"[".repeat(50_000)}${"]".repeat(50_000)}`;
		const value = parseJsonText(`{"n":1e400,"deep":${deep},"s":"x"}`);
		expect(isJsonObject(value) && value.n).toBe(Infinity);
		expect(isJsonObject(value) && value.s).toBe("x");
	});

	it("throws the SyntaxError JSON.parse throws", () => {
		expect(() => parseJsonText("{")).toThrow(SyntaxError);
	});
});

const coded = (code: unknown) => Object.assign(new Error("failed"), { code });

describe("errorCode", () => {
	it.each([
		"E",
		"ENOENT",
		"login-required",
		"auth.expired",
		"RATE_LIMITED_2",
		`A${"b".repeat(63)}`,
	])("reads the identifier-like code %s", (code) => {
		expect(errorCode(coded(code))).toBe(code);
	});

	it.each([
		["no code", undefined],
		["a number", 404],
		["an empty string", ""],
		["a leading digit", "2FA"],
		["a leading underscore", "_private"],
		["a space", "not found"],
		["a trailing line break", "ENOENT\n"],
		["65 characters", `A${"b".repeat(64)}`],
	])("reads %s as no code", (_, code) => {
		expect(errorCode(coded(code))).toBeUndefined();
	});

	it("reads a code that throws when read as no code", () => {
		const error = Object.defineProperty(new Error("failed"), "code", {
			get() {
				throw new Error("unreadable");
			},
		});

		expect(errorCode(error)).toBeUndefined();
	});
});

describe("errorDetails", () => {
	it("is the registered symbol every copy of the package shares", () => {
		expect(errorDetails).toBe(Symbol.for("crustjs.error.details"));
	});
});
