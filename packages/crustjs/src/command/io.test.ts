import { describe, expect, it } from "vite-plus/test";

import { defineExtension } from "../api/extension.ts";
import type { Renderer } from "../api/extension.ts";
import { Crust } from "./crust.ts";
import { execute } from "./execute-invocation.ts";
import { rendersResult } from "./io.ts";
import { run } from "./run-invocation.ts";

const quiet = { stdout: { write() {} }, stderr: { write() {} } };

/** An app with a Renderer selector returning `select()`, whose action records what `rendersResult` says. */
function probeApp(select?: () => Renderer | undefined) {
	const seen: Array<unknown> = [];
	const app = new Crust("app")
		.extend(
			defineExtension("render")
				.flags({ render: { type: "boolean" } })
				.renderer((ctx) => {
					seen.push(["renderer stdout", rendersResult(ctx.stdout)]);
					return ctx.flags.render === true ? select?.() : undefined;
				}),
		)
		.action(({ stdout, stderr }) => {
			seen.push(rendersResult(stdout), ["stderr", rendersResult(stderr)]);
		});
	return { app, seen };
}

describe("rendersResult", () => {
	it("is true for the action's stdout when the selected Renderer has result", async () => {
		const { app, seen } = probeApp(() => ({ text() {}, diag() {}, result() {} }));
		await execute(app, { argv: ["--render"], io: quiet });
		expect(seen).toEqual([["renderer stdout", false], true, ["stderr", false]]);
	});

	it("is false when the selected Renderer has no result, or none is selected", async () => {
		const { app, seen } = probeApp(() => ({ text() {}, diag() {} }));
		await execute(app, { argv: ["--render"], io: quiet });
		await execute(app, { argv: [], io: quiet });
		expect(seen.filter((entry) => typeof entry === "boolean")).toEqual([false, false]);
	});

	it("is false without a Renderer selector", async () => {
		let seen: unknown;
		const app = new Crust("app").action(({ stdout }) => {
			seen = rendersResult(stdout);
		});
		await execute(app, { argv: [], io: quiet });
		expect(seen).toBe(false);
		seen = undefined;
		await run(app, []);
		expect(seen).toBe(false);
	});

	it("is false under run() unless the selector picks a Renderer with result", async () => {
		const { app, seen } = probeApp(() => ({ text() {}, diag() {}, result() {} }));
		await run(app, []);
		await run(app, [], { flags: { render: true } });
		expect(seen.filter((entry) => typeof entry === "boolean")).toEqual([false, true]);
	});

	it("is false for a stream that is not an invocation's stdout", () => {
		const foreign = Object.assign((_text: string) => {}, {
			write() {},
			isTTY: false,
			columns: undefined,
		});
		expect(rendersResult(foreign)).toBe(false);
	});

	it("is false for a stream that inherits from a rendered stdout", async () => {
		let seen: Array<boolean> = [];
		const app = new Crust("app")
			.extend(defineExtension("render").renderer(() => ({ text() {}, diag() {}, result() {} })))
			.action(({ stdout }) => {
				const other: typeof stdout = Object.setPrototypeOf(
					Object.assign((_text: string) => {}, { write() {} }),
					stdout,
				);
				seen = [rendersResult(stdout), rendersResult(other)];
			});
		await execute(app, { argv: [], io: quiet });
		expect(seen).toEqual([true, false]);
	});
});
