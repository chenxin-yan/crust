import { describe, expect, it } from "vite-plus/test";

import { isJsonObject, isStringArray, parseJsonText, parseJsonValue } from "./json.ts";

describe("parseJsonValue", () => {
	it("leaves out object properties holding undefined, as JSON.stringify does", () => {
		const value = { prompt: "enabled", editor: undefined, nested: [{ a: undefined, b: 1 }] };

		const copy = parseJsonValue(value);

		expect(copy).toEqual({ prompt: "enabled", nested: [{ b: 1 }] });
		expect(Object.keys(copy as object)).toEqual(["prompt", "nested"]);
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
		expect(() => parseJsonValue(value)).toThrow(new TypeError(message));
	});

	it("names a cycle where it closes", () => {
		const value: Record<string, unknown> = { list: [] };
		(value.list as Array<unknown>).push(value);

		expect(() => parseJsonValue(value)).toThrow(new TypeError("list[0]: Cycle"));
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
