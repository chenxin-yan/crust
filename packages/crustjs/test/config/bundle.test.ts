import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/test/support/perf-budget.ts";

const entry = JSON.stringify(resolve(import.meta.dirname, "../../dist/config/index.js"));
const setup = `import { defineConfig, configCommand, configFlags } from ${entry};
const config = defineConfig({ name: "acme", user: { region: { type: "string" } } });`;
const binding = "A flag for a setting that the run does not give";
const management = "Read and change settings";

// Config uses @crustjs/store/file, not the store's field engine or typed mutations.
it("bundles defineConfig without either Extension, store field engine or typed mutations", () => {
	bundleBudget({
		name: "defineConfig",
		source: `${setup}\nconsole.log(config);`,
		target: "bun",
		absent: [binding, management, "node:async_hooks", "read-unstable transform", "readPersisted"],
	});
});

it("bundles each Config Extension independently", () => {
	for (const [name, present, absent] of [
		["configFlags", binding, management],
		["configCommand", management, binding],
	] as const) {
		bundleBudget({
			name,
			source: `${setup}\nconsole.log(${name}(config));`,
			target: "bun",
			present: [present],
			absent: [absent],
		});
	}
});
