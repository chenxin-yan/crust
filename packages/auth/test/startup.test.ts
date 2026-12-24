// A command that never signs in must not pay for `@crustjs/auth`: a client created at module
// level loads none of its Node built-ins until it is used. The fixture is bundled as
// `crust build` bundles a CLI, so a static import of a built-in would be hoisted to the top.
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { hasBun, startupBudget } from "../../crust/test/support/perf-budget.ts";

// The built-ins auth and the store load, from their own code or from the bundle's imports.
const AUTH_BUILTINS = [
	"node:crypto",
	"node:fs/promises",
	"node:http",
	"node:net",
	"node:os",
	"node:path",
	"node:util",
];

describe.skipIf(!hasBun)("a built CLI", () => {
	const acme = startupBudget({
		name: "auth",
		entry: join(import.meta.dirname, "fixtures", "startup", "cli.ts"),
		external: ["@napi-rs/keyring"],
	});

	it("loads no built-in of auth for a command that never signs in", () => {
		expect(acme.expectRun(["ping"], { doesNotLoad: AUTH_BUILTINS }).stdout).toBe("pong\n");
	});

	it("loads them when a command asks for a token", () => {
		const { stdout } = acme.expectRun(["token"], { loads: ["node:crypto", "node:path"] });
		expect(stdout).toContain("LoginRequiredError");
	});
});
