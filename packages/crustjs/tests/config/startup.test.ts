// A command that does not read the config must not pay for loading @crustjs/store. The fixture is
// bundled as `crust build` bundles a CLI, with the store left out of the bundle so that a real
// process can report when it is loaded.
import { join } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { hasBun, startupBudget } from "../../../crust/tests/perf-budget.ts";

// Both entries: the file reader comes from `@crustjs/store/file`, the paths from the root.
const STORE = ["@crustjs/store", "@crustjs/store/file"];

describe.skipIf(!hasBun)("a built CLI", () => {
	const acme = startupBudget({
		name: "config",
		entry: join(import.meta.dirname, "fixtures", "startup", "cli.ts"),
		external: ["@crustjs/store"],
	});
	// The fixture's own variable comes only from the case, never from this shell.
	beforeAll(() => vi.stubEnv("ACME_ORG", undefined));

	it("does not load the store for a command that uses no setting", () => {
		expect(acme.expectRun(["ping"], { doesNotLoad: STORE }).stdout).toBe("pong\n");
	});

	// The fixture's settings are all `both`, so no file can warn of one, and a run keeps no state.
	// Config gets AsyncLocalStorage from node:async_hooks only to enter a run's state.
	// oxlint-disable-next-line vitest/expect-expect -- `expectRun` asserts.
	it("loads no node:async_hooks, so enters no run state, for a config that cannot warn", () => {
		for (const command of ["ping", "show"]) {
			acme.expectRun([command], { doesNotLoad: ["node:async_hooks"] });
		}
	});

	it("does not load the store for a setting its variable gave", () => {
		const { stdout } = acme.expectRun(["show"], {
			env: { ACME_ORG: "acme-corp" },
			doesNotLoad: STORE,
		});
		expect(stdout).toBe("org=acme-corp\n");
	});

	it("loads the store when a setting comes from the files", () => {
		expect(acme.expectRun(["show"], { loads: STORE }).stdout).toBe("org=undefined\n");
	});
});
