import { builtinModules } from "node:module";

import { describe, expect, it } from "vite-plus/test";

import { NODE_BUILTIN_MODULES } from "../../src/node-builtins.ts";

describe("NODE_BUILTIN_MODULES", () => {
	it("lists only modules the running Node.js provides", () => {
		expect([...NODE_BUILTIN_MODULES].filter((name) => !builtinModules.includes(name))).toEqual([]);
	});
});
