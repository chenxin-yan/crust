import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { Crust, run } from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { help, json, onResult } from "./index.ts";

describe("onResult", () => {
	it("narrows the validated result once and prints it without replacing it", async () => {
		const results = onResult(async (result, { exitCode }) => {
			if (result !== 2) {
				return undefined;
			}
			exitCode(1);
			return ({ stderr }) => {
				stderr("check failed");
				return `${result} problems`;
			};
		});
		const app = new Crust("cli")
			.extend(results)
			.command("other", (cmd) => cmd.action(() => false))
			.result(z.string().transform(Number))
			.action(() => "2");

		expect(await run(app, [])).toEqual({
			status: "completed",
			result: 2,
			exitCode: 1,
			stdout: "2 problems\n",
			stderr: "check failed\n",
		});
		expect(await run(app, ["other"])).toMatchObject({
			result: false,
			exitCode: 0,
			stdout: "",
			stderr: "",
		});
	});

	it("rejects a second handler even across separate extend calls", () => {
		const app = new Crust("cli").extend(onResult(() => {}));
		// @ts-expect-error -- a second handler has the same built-in Extension id.
		expect(() => app.extend(onResult(() => {}))).toThrow("already registered");
	});

	it("lets JSON and a command printer replace only the fallback, in either order", async () => {
		const results = onResult((result, { exitCode }) => {
			if (result === false) {
				exitCode(1);
			}
			return () => {
				throw new Error("unused printer");
			};
		});
		for (const app of [
			new Crust("cli").extend(results, json()),
			new Crust("cli").extend(json(), results),
		]) {
			const check = app.action(() => false);
			const expected = { exitCode: 1, stdout: "false\n", stderr: "" };
			expect(await captureExecute(check, ["--json"])).toEqual(expected);
			expect(await run(check, [], { flags: { json: true } })).toEqual({
				...expected,
				status: "completed",
				result: false,
			});
			const custom = check.print(() => "changed");
			expect(await captureExecute(custom, [])).toEqual({
				exitCode: 1,
				stdout: "changed\n",
				stderr: "",
			});
		}
	});

	it("respects explicit zero and ignores status changes after the handler returns", async () => {
		const app = new Crust("cli").extend(
			onResult((_, { exitCode }) => {
				exitCode(2);
				exitCode(1);
				queueMicrotask(() => exitCode(0));
				return async () => {
					await Promise.resolve();
					exitCode(3);
				};
			}),
		);
		const check = app.action(() => false);
		const ok = app.action(({ exitCode }) => exitCode(0));
		expect((await run(check, [])).exitCode).toBe(1);
		expect((await captureExecute(check, [])).exitCode).toBe(1);
		expect((await run(ok, [])).exitCode).toBe(0);
	});

	it("skips handled invocations, actionless commands and invalid results", async () => {
		const app = new Crust("cli").extend(
			onResult(() => {
				throw new Error("unexpected result");
			}),
		);
		const invalid = app.result(z.number().positive()).action(() => 0);
		expect(await run(app, [])).toMatchObject({ status: "completed" });
		expect((await captureExecute(invalid.extend(help()), ["--help"])).exitCode).toBe(0);
		expect(await run(invalid, [])).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT" },
		});
	});

	it("fails the invocation for an invalid code or a throwing printer", async () => {
		const app = new Crust("cli").extend(
			onResult((result, { exitCode }) => {
				if (typeof result === "number") {
					exitCode(result);
				}
				return () => {
					throw new Error("printer failed");
				};
			}),
		);
		const invalid = app.action(() => 1.5);
		const unprintable = app.action(() => {});
		expect(await run(invalid, [])).toMatchObject({
			status: "failed",
			error: expect.any(RangeError),
		});
		expect(await run(unprintable, [])).toMatchObject({
			status: "failed",
			error: { message: "printer failed" },
		});
	});
});
