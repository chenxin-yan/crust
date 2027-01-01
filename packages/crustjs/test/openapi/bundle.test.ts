import { resolve } from "node:path";

import { it } from "vite-plus/test";

import { bundleBudget } from "../../../crust/test/support/perf-budget.ts";

const core = JSON.stringify(resolve(import.meta.dirname, "../../dist/index.js"));
const openapi = JSON.stringify(resolve(import.meta.dirname, "../../dist/openapi/index.js"));
const options = `{spec:new URL("./api.json",import.meta.url),baseUrl:"https://example.com"}`;
const raw = ["Send a request to any endpoint", "api preview: --body"];

it("keeps schema conversion, generation, pagination and raw commands out of client-only bundles", () => {
	bundleBudget({
		name: "apiClient()",
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		source: `import {defineCommand,execute} from ${core};
import {apiClient} from ${openapi};
const service = apiClient(${options});
await execute(defineCommand("tool").extend(service).use(service).action(async ({ctx}) => (await ctx.api).call("list")));`,
		present: ["api: no operation"],
		absent: [...raw, "fetchNextPage:", "index.json", "exclusiveMinimum"],
	});
});

it("includes operation generation without raw requests or previews by default", () => {
	bundleBudget({
		name: "defineApi().command()",
		target: "node",
		define: { __CRUST_BUILT__: "true" },
		source: `import {execute} from ${core};
import {defineApi} from ${openapi};
await execute(defineApi(${options}).command("tool"));`,
		present: ["index.json", "fetchNextPage:"],
		absent: [...raw, "excluded by policy"],
	});
});
