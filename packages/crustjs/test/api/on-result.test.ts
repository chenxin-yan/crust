import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { help, json } from "../../src/extensions/index.ts";
import { defineCommand, defineExtension, run } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

describe("onResult", () => {
	it("narrows the validated result once and prints it without replacing it", async () => {
		const results = defineExtension("counts")
			.flags({ quiet: { type: "boolean" } })
			.onResult(async (result, context) => {
				expect("stdout" in context || "stderr" in context || "stdin" in context).toBe(false);
				if (result !== 2) {
					return undefined;
				}
				return {
					exitCode: 1,
					print: ({ stderr }) => {
						if (!context.flags.quiet) {
							stderr("check failed");
						}
						return `${result} problems`;
					},
				};
			});
		const app = defineCommand("cli")
			.extend(results)
			.add(defineCommand("other").action(() => false))
			.result(z.string().transform(Number))
			.action(() => "2");

		expect(await run(app, [])).toEqual({
			diagnostics: [],
			status: "completed",
			result: 2,
			exitCode: 1,
			stdout: "2 problems\n",
			stderr: "check failed\n",
		});
		expect(await run(app, [], { flags: { quiet: true } })).toMatchObject({
			exitCode: 1,
			stderr: "",
			stdout: "2 problems\n",
		});
		expect(await run(app, ["other"])).toMatchObject({
			result: false,
			exitCode: 0,
			stdout: "",
			stderr: "",
		});
	});

	it("uses the first matching decision as a whole, including after an async decline", async () => {
		const specific = defineExtension("specific").onResult(async (value) =>
			value === "changed" ? { exitCode: 1 } : undefined,
		);
		const fallback = defineExtension("fallback").onResult(() => ({
			print: () => "default view",
		}));
		const last = defineExtension("last").onResult(() => {
			throw new Error("already handled");
		});
		const app = defineCommand("cli").extend(specific).extend(fallback, last);
		const changed = app.action(() => "changed");
		const other = app.action(() => "other");
		expect(await run(changed, [])).toMatchObject({ exitCode: 1, stdout: "" });
		expect(await run(other, [])).toMatchObject({ exitCode: 0, stdout: "default view\n" });

		const reversed = defineCommand("cli")
			.extend(fallback, specific)
			.action(() => "changed");
		expect(await run(reversed, [])).toMatchObject({ exitCode: 0, stdout: "default view\n" });
	});

	it("lets JSON and a command printer replace only the fallback, in either order", async () => {
		const results = defineExtension("checks").onResult(() => ({
			exitCode: 1,
			print() {
				throw new Error("unused printer");
			},
		}));
		for (const app of [
			defineCommand("cli").extend(results, json()),
			defineCommand("cli").extend(json(), results),
		]) {
			const check = app.action(() => false);
			const expected = { exitCode: 1, stdout: "false\n", stderr: "" };
			expect(await captureExecute(check, ["--json"])).toEqual(expected);
			expect(await run(check, [], { flags: { json: true } })).toEqual({
				...expected,
				diagnostics: [],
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

	it("keeps an explicit action status, including zero, and still uses the fallback printer", async () => {
		const app = defineCommand("cli").extend(
			defineExtension("checks").onResult(() => ({ exitCode: 1, print: () => "done" })),
		);
		for (const code of [0, 3]) {
			const check = app.action(({ exitCode }) => exitCode(code));
			expect(await run(check, [])).toMatchObject({ exitCode: code, stdout: "done\n" });
		}
	});

	it("skips handled invocations, actionless commands and invalid results", async () => {
		const app = defineCommand("cli").extend(
			defineExtension("checks").onResult(() => {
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

	it("runs once for a generator's return and stops on a rejection instead of trying another hook", async () => {
		const results = defineExtension("policy").onResult(async (value) => {
			if (value !== "done") {
				throw new Error("unexpected yield");
			}
			throw new Error("policy failed");
		});
		const app = defineCommand("cli")
			.extend(
				results,
				defineExtension("fallback").onResult(() => ({ exitCode: 3 })),
			)
			.action(async function* () {
				yield "event";
				return "done";
			});
		expect(await run(app, [])).toMatchObject({
			status: "failed",
			error: { message: "policy failed" },
			events: ["event"],
		});
	});

	it("fails the invocation for an invalid code or a throwing printer", async () => {
		const app = defineCommand("cli").extend(
			defineExtension("checks").onResult((result) => ({
				exitCode: typeof result === "number" ? result : 0,
				print() {
					throw new Error("printer failed");
				},
			})),
		);
		const invalid = app.action(() => 1.5);
		const unprintable = app.action(() => {});
		const explicit = app.action(({ exitCode }) => {
			exitCode(0);
			return 1.5;
		});
		for (const command of [invalid, explicit]) {
			expect(await run(command, [])).toMatchObject({
				status: "failed",
				error: expect.any(RangeError),
			});
		}
		expect((await captureExecute(explicit, [])).stderr).toContain("onResult");
		expect(await run(unprintable, [])).toMatchObject({
			status: "failed",
			error: { message: "printer failed" },
		});
	});
});
