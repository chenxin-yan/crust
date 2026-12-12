import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { styleMethodNames } from "./ansi-codes.ts";
import type { StyleMethodName } from "./ansi-codes.ts";
import { style } from "./create-style.ts";
// oxlint-disable-next-line import/no-namespace -- the module is the subject: each style method is looked up on it by name
import * as runtimeExports from "./runtime-exports.ts";
import type { PlainStyleFn } from "./types.ts";

const bareExports: Record<StyleMethodName, PlainStyleFn> = runtimeExports;

const originalStdoutIsTTY = process.stdout.isTTY;

afterEach(() => {
	vi.unstubAllEnvs();
	Object.defineProperty(process.stdout, "isTTY", {
		configurable: true,
		value: originalStdoutIsTTY,
	});
});

const colorVariables = ["NO_COLOR", "FORCE_COLOR", "COLORTERM", "TERM"] as const;

interface Environment {
	readonly name: string;
	readonly isTTY: boolean;
	readonly env: { readonly [Variable in (typeof colorVariables)[number]]?: string };
}

const environments: ReadonlyArray<Environment> = [
	{ name: "TTY", isTTY: true, env: {} },
	{ name: "TTY with NO_COLOR", isTTY: true, env: { NO_COLOR: "1" } },
	{ name: "TTY with TERM=dumb", isTTY: true, env: { TERM: "dumb" } },
	{ name: "non-TTY", isTTY: false, env: {} },
	{ name: "non-TTY with FORCE_COLOR=1", isTTY: false, env: { FORCE_COLOR: "1" } },
	{ name: "TTY with FORCE_COLOR=0", isTTY: true, env: { FORCE_COLOR: "0" } },
];

describe("runtime exports", () => {
	it("exports plain functions that do not chain", () => {
		for (const name of styleMethodNames) {
			const fn: object = bareExports[name];
			expect(Object.getPrototypeOf(fn) === Function.prototype, name).toBe(true);
			const chainKeys = [...styleMethodNames, "open", "close", "fg", "bg"].filter(
				(key) => key in fn,
			);
			expect(chainKeys, name).toEqual([]);
		}
	});

	it.each(environments)("matches the default style instance ($name)", ({ isTTY, env }) => {
		for (const key of colorVariables) {
			vi.stubEnv(key, env[key]);
		}
		Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: isTTY });

		const url = "https://crustjs.com";
		expect(runtimeExports.link("docs", url, { id: "intro" })).toBe(
			style.link("docs", url, { id: "intro" }),
		);
		expect(() => runtimeExports.link("docs", "bad url")).toThrow(TypeError);

		for (const name of styleMethodNames) {
			const bare = bareExports[name];
			const chain = style[name];
			for (const input of ["text", "", undefined, null, 42, `a ${style.bold("b")} c`]) {
				expect(bare(input), `${name}(${String(input)})`).toBe(chain(input));
			}
			expect(bare`x ${style[name]("y")} ${1}`, `${name} template`).toBe(
				chain`x ${style[name]("y")} ${1}`,
			);
		}
	});
});
