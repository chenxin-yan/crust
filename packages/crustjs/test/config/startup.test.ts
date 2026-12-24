// A command that does not read the config must not pay for loading @crustjs/store. The fixture is
// bundled as `crust build` bundles a CLI, with the store left out of the bundle so that a real
// process can report when it is loaded.
import { join } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { hasBun, startupBudget } from "../../../crust/test/support/perf-budget.ts";

// Both entries: the file reader comes from `@crustjs/store/file`, the paths from the root.
const STORE = ["@crustjs/store", "@crustjs/store/file"];

describe.skipIf(!hasBun)("a built CLI", () => {
	const acme = startupBudget({
		name: "config",
		entry: join(import.meta.dirname, "../fixtures/config/startup/cli.ts"),
		external: ["@crustjs/store"],
	});
	// The fixture's own variable comes only from the case, never from this shell.
	beforeAll(() => vi.stubEnv("ACME_ORG", undefined));

	// All settings are shared, so neither command needs node:async_hooks for per-run warnings.
	it("does not load the store for a command that uses no setting", () => {
		const { stdout } = acme.expectRun(["ping"], { doesNotLoad: [...STORE, "node:async_hooks"] });
		expect(stdout).toBe("pong\n");
	});

	it("does not load the store for a setting its variable gave", () => {
		const { stdout } = acme.expectRun(["show"], {
			env: { ACME_ORG: "acme-corp" },
			doesNotLoad: STORE,
		});
		expect(stdout).toBe("org=acme-corp\n");
	});

	it("loads the store when a setting comes from the files", () => {
		const { stdout } = acme.expectRun(["show"], {
			loads: STORE,
			doesNotLoad: ["node:async_hooks"],
		});
		expect(stdout).toBe("org=undefined\n");
	});
});
