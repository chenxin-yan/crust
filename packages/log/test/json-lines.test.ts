import type { JsonValue } from "@crustjs/utils/json";
import { parseJsonText } from "@crustjs/utils/json";
import { expect, it } from "vite-plus/test";

import { jsonLines } from "../src/json-lines.ts";
import { createLogger } from "../src/logger.ts";

it("writes independent records, with no terminal controls or reserved field names", () => {
	const writes: Array<string> = [];
	const output = { isTTY: true, write: (chunk: string) => writes.push(chunk) };
	const log = createLogger({ sink: jsonLines({ output }) });
	const message = "one\n\r\u001b[31m\u009b\u0085\u2028\u2029\u202etwo";
	const fields = { level: "error", message: "forged", [message]: message, ["__proto__"]: false };
	log.info(message, fields);
	log.warn("done");
	for (const line of writes) {
		expect(line).toMatch(/^[^\p{Cc}\p{Bidi_Control}\u2028\u2029]+\n$/u);
	}
	expect(writes.map(parseJsonText)).toEqual([
		{ level: "info", message, fields },
		{ level: "warn", message: "done", fields: {} },
	]);
});

it("keeps useful fields, never calls serialization hooks or publishes error details", () => {
	const writes: Array<string> = [];
	const sink = jsonLines({ output: { write: (chunk) => writes.push(chunk) } });
	const error = Object.assign(new TypeError("offline", { cause: "secret" }), {
		token: "secret",
		toJSON: () => "secret",
	});
	const nested = {
		get broken(): never {
			throw new Error("secret");
		},
		error,
	};
	const recursive: Array<unknown> = [nested, nested];
	recursive.push(recursive);
	createLogger({ sink, fields: nested }).error("retry", {
		recursive,
		numbers: [1n, Number.NaN, Infinity, -Infinity, 0],
		unsupported: [undefined, Symbol("secret"), () => "secret", new Map()],
		custom: { token: "secret", toJSON: () => "redacted" },
	});
	const safe = { broken: "[Unreadable]", error: { name: "TypeError", message: "offline" } };
	expect(writes.join("")).not.toContain("secret");
	expect(parseJsonText(writes.join(""))).toEqual({
		level: "error",
		message: "retry",
		fields: {
			...safe,
			recursive: [safe, safe, "[Circular]"],
			numbers: ["1", "NaN", "Infinity", "-Infinity", 0],
			unsupported: Array.from({ length: 4 }, () => "[Unsupported]"),
			custom: "[Unsupported]",
		},
	});
});

it("bounds pathological nesting, sparse arrays and unreadable values without dropping the event", () => {
	const writes: Array<string> = [];
	const sink = jsonLines({ output: { write: (chunk) => writes.push(chunk) } });
	let deep: JsonValue = 1;
	for (let index = 0; index < 15_000; index++) {
		deep = [deep];
	}
	const proxy = Proxy.revocable({}, {});
	proxy.revoke();
	const sparse: Array<string> = [];
	sparse.length = 2 ** 32 - 1;
	createLogger({ sink }).warn("problem", { deep, sparse, proxy: proxy.proxy, ok: true });
	let expected: JsonValue = "[Limit]";
	for (let index = 0; index < 32; index++) {
		expected = [expected];
	}
	expect(parseJsonText(writes.join(""))).toMatchObject({
		fields: { deep: expected, sparse: "[Limit]", proxy: "[Unreadable]", ok: true },
	});
});

it("leaves injected writer failures to the caller", () => {
	const sink = jsonLines({
		output: {
			write() {
				throw new Error("offline");
			},
		},
	});
	expect(() => createLogger({ sink }).info("hello")).toThrow("offline");
});
