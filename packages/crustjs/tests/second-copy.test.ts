import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// Contexts carry their own copy of Core’s runtime.

const corePkg = resolve(import.meta.dirname, "..");

let copyDir: string;

beforeAll(() => {
	// Under the package, so the copy resolves Core's own dependencies.
	copyDir = mkdtempSync(join(corePkg, "node_modules", ".second-copy-"));
	cpSync(join(corePkg, "dist"), join(copyDir, "dist"), { recursive: true });
});

afterAll(() => rmSync(copyDir, { recursive: true, force: true }));

it("reports a foreign action context as a failed nested invocation", () => {
	const source = `import { defineCommand, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { runCommand } from ${JSON.stringify(join(copyDir, "dist/index.js"))};
const outcome = await run(defineCommand("app").action(ctx => runCommand(ctx, ["child"])), []);
console.log(outcome.status, outcome.result.status, outcome.result.error.message);`;
	const result = spawnSync("node", ["--input-type=module", "--eval", source], {
		encoding: "utf8",
		timeout: 10_000,
	});
	expect(result.status).toBe(0);
	expect(result.stdout).toMatch(/^completed failed .*this copy of crustjs/);
});

it("rejects binding helpers from another copy of Core", () => {
	const source = `import { defineCommand, defineExtension, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { bindDefaults, bindInput, bindText } from ${JSON.stringify(join(copyDir, "dist/index.js"))};
for (const bind of [bindDefaults, bindInput, bindText]) {
	const extension = defineExtension("foreign").defaults(ctx => bind(ctx, {}));
	const outcome = await run(defineCommand("app").extend(extension).action(() => {}), []);
	console.log(outcome.status, outcome.error.message);
}`;
	const result = spawnSync("node", ["--input-type=module", "--eval", source], {
		encoding: "utf8",
		timeout: 10_000,
	});
	expect(result.status).toBe(0);
	expect(result.stdout).toBe(
		"failed Pass the original hook context from this copy of crustjs\n".repeat(3),
	);
});

describe("a command defined by another copy of Core", () => {
	it.each([false, true])(
		"accepts plain commands but refuses foreign handles (built: %s)",
		(built) => {
			const source = `import { defineCommand, defineContext, defineExtension, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import * as other from ${JSON.stringify(join(copyDir, "dist/index.js"))};

if (${built}) globalThis.__CRUST_BUILT__ = true;
const db = other.defineContext("db").setup(() => "connected");
const child = other.defineCommand("child");
const host = defineCommand("app");
const configured = host.provide(defineContext("host").setup(() => true)())
	.extend(defineExtension("host").provide(defineContext("db").setup(() => "local")()));
const invoke = async (parent, command) => {
	const outcome = await run(parent.add(command.action(({ ctx }) => Object.keys(ctx))), ["child"]);
	return outcome.status === "failed" ? outcome.error.details?.reason : outcome.result;
};
const results = [];
for (const parent of [host, configured]) {
	results.push({
		plain: await invoke(parent, child),
		provided: await invoke(parent, child.provide(db())),
		demanded: await invoke(parent, child.use(db)),
		both: await invoke(parent, child.provide(db()).use(db)),
		extended: await invoke(parent, child.extend(other.defineExtension("policy").preRun(() => {}))),
	});
}
const reference = other.defineExtension("host");
const byId = child.use(reference.factory(ext => ext.provide(db())));
results.push({
	missing: await invoke(host, byId),
	byId: await invoke(configured, byId),
	byValue: await invoke(configured, child.use(reference)),
	withProvider: await invoke(configured, child.use(reference.provide(db()))),
});
process.stdout.write(JSON.stringify(results));`;
			const { stdout, stderr, status } = spawnSync(
				"node",
				["--input-type=module", "--eval", source],
				{
					encoding: "utf8",
					timeout: 10_000,
				},
			);
			expect({ stderr, status }).toEqual({ stderr: "", status: 0 });
			const expected = {
				plain: [],
				provided: "foreign-handle",
				demanded: "foreign-handle",
				both: "foreign-handle",
				extended: "foreign-handle",
			};
			expect(JSON.parse(stdout)).toEqual([
				expected,
				expected,
				{
					missing: "missing-extension",
					byId: ["db"],
					byValue: "foreign-handle",
					withProvider: "foreign-handle",
				},
			]);
		},
	);
});

describe("a Context defined by another copy of Core", () => {
	it.each([false, true])(
		"is refused by .provide() and by the provide option (built: %s)",
		(built) => {
			const source = `import { defineCommand, CrustError, run } from ${JSON.stringify(join(corePkg, "dist/index.js"))};
import { defineContext } from ${JSON.stringify(join(copyDir, "dist/index.js"))};

if (${built}) globalThis.__CRUST_BUILT__ = true;
const db = defineContext("db").setup(() => "connected");
const report = (error) =>
	error instanceof CrustError ? [error.code, error.details?.reason, error.message] : String(error);

const results = {};
try {
	defineCommand("app").provide(db());
	results.provide = "accepted";
} catch (error) {
	results.provide = report(error);
}
const app = defineCommand("app").action(({ ctx }) => Object.keys(ctx));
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
				'"db" was defined by another copy of crustjs, or is not a Context or an Extension. Install a single version.',
			];
			expect({ stderr, status }).toEqual({ stderr: "", status: 0 });
			expect(JSON.parse(stdout)).toEqual({ provide: refused, option: refused });
		},
	);
});
