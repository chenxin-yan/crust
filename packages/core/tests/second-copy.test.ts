import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { ensureDist } from "./helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// A second copy of Core in one process — a duplicate install, or a module a test
// runner loaded again. Its Contexts are not this copy's: each carries its own
// copy's runtime, and this copy must refuse them where they are handed over.
// ────────────────────────────────────────────────────────────────────────────

const corePkg = resolve(import.meta.dirname, "..");

let copyDir: string;

beforeAll(() => {
	ensureDist();
	// Under the package, so the copy resolves Core's own dependencies.
	copyDir = mkdtempSync(join(corePkg, "node_modules", ".second-copy-"));
	cpSync(join(corePkg, "dist"), join(copyDir, "dist"), { recursive: true });
});

afterAll(() => rmSync(copyDir, { recursive: true, force: true }));

it("reports a foreign action context as a failed nested invocation", () => {
	const source = `import { Crust, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { runCommand } from ${JSON.stringify(join(copyDir, "dist/index.js"))};
const outcome = await run(new Crust("app").action(ctx => runCommand(ctx, ["child"])), []);
console.log(outcome.status, outcome.result.status, outcome.result.error.message);`;
	const result = spawnSync("node", ["--input-type=module", "--eval", source], {
		encoding: "utf8",
		timeout: 10_000,
	});
	expect(result.status).toBe(0);
	expect(result.stdout).toMatch(/^completed failed .*this copy of @crustjs\/core/);
});

it("rejects binding helpers from another copy of Core", () => {
	const source = `import { Crust, defineExtension, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { bindDefaults, bindInput, bindText } from ${JSON.stringify(join(copyDir, "dist/index.js"))};
for (const bind of [bindDefaults, bindInput, bindText]) {
	const extension = defineExtension("foreign").defaults(ctx => bind(ctx, {}));
	const outcome = await run(new Crust("app").extend(extension).action(() => {}), []);
	console.log(outcome.status, outcome.error.message);
}`;
	const result = spawnSync("node", ["--input-type=module", "--eval", source], {
		encoding: "utf8",
		timeout: 10_000,
	});
	expect(result.status).toBe(0);
	expect(result.stdout).toBe(
		"failed Pass the original hook context from this copy of @crustjs/core\n".repeat(3),
	);
});

describe("a Context defined by another copy of Core", () => {
	it.each([false, true])(
		"is refused by .provide() and by the provide option (built: %s)",
		(built) => {
			const source = `import { Crust, CrustError, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { defineContext } from ${JSON.stringify(join(copyDir, "dist/index.js"))};

if (${built}) globalThis.__CRUST_BUILT__ = true;
const db = defineContext("db").setup(() => "connected");
const report = (error) =>
	error instanceof CrustError ? [error.code, error.details?.reason, error.message] : String(error);

const results = {};
try {
	new Crust("app").provide(db());
	results.provide = "accepted";
} catch (error) {
	results.provide = report(error);
}
const app = new Crust("app").action(({ ctx }) => Object.keys(ctx));
const outcome = await run(app, [], {}, { provide: [db()] });
results.option = outcome.status === "failed" ? report(outcome.error) : outcome.result;
process.stdout.write(JSON.stringify(results));
`;
			const { stdout, stderr, status } = spawnSync(
				"node",
				["--input-type=module", "--eval", source],
				{ encoding: "utf8", timeout: 10_000 },
			);
			const refused = [
				"DEFINITION",
				"foreign-handle",
				'"db" was defined by another copy of @crustjs/core, or is not a Context or an Extension. Install a single version.',
			];
			expect({ stderr, status }).toEqual({ stderr: "", status: 0 });
			expect(JSON.parse(stdout)).toEqual({ provide: refused, option: refused });
		},
	);
});
