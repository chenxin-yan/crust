import type { StandardSchema } from "@crustjs/utils/schema";
import { expect, it } from "vite-plus/test";

import { Crust } from "../command/crust.ts";
import { execute } from "../command/execute-invocation.ts";
import { run } from "../command/run-invocation.ts";
import { defineExtension } from "./extension.ts";

it("false-capable scope can omit defaulted flags from both descendant hooks", async () => {
	function extension(recursive: boolean) {
		return defineExtension("scope")
			.flags({ port: { type: "number", default: 123, recursive } })
			.preRun(({ flags }) => {
				seen.push(flags.port);
			})
			.postRun(({ flags }) => {
				seen.push(flags.port);
			});
	}
	const seen: Array<unknown> = [];
	for (const recursive of [false, true]) {
		const result = await run(
			new Crust("cli").extend(extension(recursive)).command("child", (c) => c.action(() => {})),
			["child"],
		);
		expect(result.status).toBe("completed");
	}
	expect(seen).toEqual([undefined, undefined, 123, 123]);
});

it("exposes a child's own value when it reuses a root-only flag name", async () => {
	const seen: Array<unknown> = [];
	const extension = defineExtension("scope")
		.flags({ port: { type: "number", recursive: false } })
		.preRun(({ flags }) => {
			seen.push(flags.port);
		});
	const app = new Crust("cli")
		.extend(extension)
		.command("child", (cmd) =>
			cmd.flags({ port: { type: "string" } }).action(({ flags }) => flags.port),
		);
	const outcome = await run(app, ["child"], { flags: { port: "auto" } });
	expect(outcome).toMatchObject({ status: "completed", result: "auto" });
	expect(seen).toEqual(["auto"]);
});

it("uncertain flag collections may be empty or leave the name to another extension", async () => {
	const uncertainFlags: Record<string, { type: "number"; default: number }> = {};
	const seen: Array<unknown> = [];
	const observer = defineExtension("observer")
		.flags(uncertainFlags)
		.setup(({ flags }) => {
			seen.push(flags.port);
		});
	expect((await run(new Crust("cli").extend(observer), [])).status).toBe("completed");
	const supplier = defineExtension("supplier").flags({
		port: {
			type: "string",
			default: "text",
		},
	});
	expect((await run(new Crust("cli").extend(observer, supplier), [])).status).toBe("completed");
	expect(seen).toEqual([undefined, "text"]);
});

it("optional schema multiplicity exposes raw arrays in hooks, not validated output", async () => {
	const schema: StandardSchema<unknown, number> = {
		"~standard": { version: 1, vendor: "test", validate: () => ({ value: 42 }) },
	};
	type OptionalToggle = { type: "boolean"; schema: typeof schema; multiple?: true };
	const toggle: OptionalToggle = {
		type: "boolean",
		schema,
		multiple: true,
	};
	const seen: Array<unknown> = [];
	const ext = defineExtension("schema")
		.flags({ toggle })
		.preRun(({ flags }) => {
			seen.push(flags.toggle);
		})
		.postRun(({ flags }) => {
			seen.push(flags.toggle);
		});
	const exitCode = await execute(
		new Crust("cli").extend(ext).action(({ flags }) => {
			seen.push(flags.toggle);
		}),
		{ argv: ["--toggle"] },
	);
	expect(exitCode).toBe(0);
	expect(seen).toEqual([[true], 42, [true]]);
});
