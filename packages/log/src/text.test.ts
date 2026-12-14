import { stripVTControlCharacters } from "node:util";

import { stringWidth } from "@crustjs/format";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createLogger } from "./logger.ts";
import { text } from "./text.ts";

beforeEach(() => {
	vi.stubEnv("TERM", "xterm-256color");
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", "0");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

function capture(isTTY: boolean, columns = 80) {
	const writes: Array<string> = [];
	const output = { isTTY, columns, write: (chunk: string) => writes.push(chunk) };
	const log = createLogger({ sink: text({ output }), level: "debug" });
	return { log, writes, output };
}

it("keeps short scalar fields inline and aligns complex or longer groups under the message", () => {
	const { log, writes } = capture(true);
	log.info("Server started", { host: "localhost", port: 3000 });
	log.warn("Retrying request", { method: "POST", path: "/v1/deploys", attempt: 2 });
	log.debug("Sent", { 表: [1, 2], é: true });
	log.error("Failed", { error: Object.assign(new Error("offline"), { token: "secret" }) });
	expect(writes).toEqual([
		"• Server started  host: localhost · port: 3000\n",
		"▲ Retrying request\n│  method   POST\n│  path     /v1/deploys\n│  attempt  2\n",
		"· Sent\n│  表  [1,2]\n│  é   true\n",
		"✗ Failed\n│  error  offline\n",
	]);
});

it("uses live visible width, reduces padding and wraps without dropping graphemes", () => {
	const { log, writes, output } = capture(true, 15);
	log.info("OK", { a: "表表表" });
	output.columns--;
	log.info("OK", { a: "表表表" });
	output.columns = 10;
	log.info("1234567890", { a: "abcdefghij" });
	log.warn("OK", { longlongkey: "👩‍💻表é👩‍💻abcdef" });
	expect(writes.slice(0, 3)).toEqual([
		"• OK  a: 表表表\n",
		"• OK\n│  a  表表表\n",
		"• 12345678\n  90\n│ a abcdef\n│   ghij\n",
	]);
	const last = writes.at(-1) ?? "";
	expect(last.split("\n").every((line) => stringWidth(line) <= 10)).toBe(true);
	expect(last.match(/👩‍💻/gu)).toHaveLength(2);
	expect(last).toContain("é");
});

it.each([1, 5])("stacks keys and values when %i columns cannot hold both", (width) => {
	const { log, writes } = capture(true, width);
	log.warn("retry", { host: "localhost" });
	const result = writes.join("");
	expect(result.split("\n").every((line) => stringWidth(line) <= width)).toBe(true);
	expect(result.replaceAll(/[│\s]/gu, "")).toBe("▲retryhost:localhost");
});

it("binds color to the writer without letting environment switches choose the layout", () => {
	vi.stubEnv("FORCE_COLOR", undefined);
	const tty = capture(true);
	tty.log.info("ready", { port: 80 });
	tty.log.error("failed");
	expect(tty.writes[0]).toContain("\u001b[36m•");
	expect(tty.writes[0]).toContain("\u001b[2mport");
	expect(tty.writes[1]).toContain("\u001b[31m✗");
	expect(tty.writes[1]).toContain("\u001b[1mfailed");
	vi.stubEnv("NO_COLOR", "1");
	const plain = capture(true);
	plain.log.warn("warn", { x: {} });
	expect(plain.writes[0]).not.toContain("\u001b[33m");
	expect(plain.writes.map(stripVTControlCharacters)).toEqual(["▲ warn\n│  x  {}\n"]);
	vi.stubEnv("FORCE_COLOR", "1");
	const pipe = capture(false);
	pipe.log.warn("warn");
	expect(pipe.writes[0]).toContain("\u001b[33mwarn");
	expect(pipe.writes.map(stripVTControlCharacters)).toEqual(["warn   warn\n"]);
});

it("writes one aligned pipe line, escaping controls in messages, keys and nested data", () => {
	const { log, writes } = capture(false, 10);
	const values: Array<unknown> = [1n, Infinity, undefined, Symbol(), new Error("oops\n")];
	values.push(values);
	log.debug("a\nb\r\u001b[32m", { "key\n": "a\tb\u009b\u2028" });
	log.info("OK");
	log.warn("retry", {
		values,
		get broken(): never {
			throw new Error("secret");
		},
	});
	log.error("fail", { error: new Error("offline\n") });
	expect(writes).toEqual([
		"debug  a\\nb\\r\\u001b[32m  key\\n: a\\tb\\u009b\\u2028\n",
		"info   OK\n",
		'warn   retry  values: ["1","Infinity","[Unsupported]","[Unsupported]","oops\\n","[Circular]"] · broken: [Unreadable]\n',
		"error  fail  error: offline\\n\n",
	]);
});
