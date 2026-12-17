import type { StandardSchema } from "@crustjs/utils/schema";
import { expect, it } from "vite-plus/test";

import { Crust } from "../command/crust.ts";
import { execute } from "../command/execute-invocation.ts";
import { bindInput } from "../command/input-binding.ts";
import { run } from "../command/run-invocation.ts";
import { captureExecute } from "../testing/index.ts";
import { defineContext } from "./context.ts";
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

it("keeps child ports out of the root Extension even when both values are numbers", async () => {
	const seen: Array<unknown> = [];
	const server = defineExtension("server")
		.flags({ port: { type: "number", recursive: false } })
		.preRun(({ flags, input }) => {
			seen.push([flags.port, input.flags.port]);
		})
		.onResult((_, { flags }) => (flags.port === undefined ? undefined : { exitCode: 3 }));
	const app = new Crust("cli")
		.extend(server)
		.command("serial", (cmd) =>
			cmd.flags({ port: { type: "number" } }).action(({ flags }) => flags.port),
		)
		.command("connect", (cmd) =>
			cmd.flags({ port: { type: "string" } }).action(({ flags }) => flags.port),
		)
		.action(({ flags }) => flags.port);
	expect(await run(app, [], { flags: { port: 3000 } })).toMatchObject({
		result: 3000,
		exitCode: 3,
	});
	expect(await run(app, ["serial"], { flags: { port: 4 } })).toMatchObject({
		result: 4,
		exitCode: 0,
	});
	expect(await run(app, ["connect"], { flags: { port: "auto" } })).toMatchObject({
		result: "auto",
		exitCode: 0,
	});
	expect(seen).toEqual([
		[3000, 3000],
		[undefined, 4],
		[undefined, "auto"],
	]);
});

it("shares live input but limits flag access to declarations and transitive Context flags", async () => {
	const auth = defineContext("auth")
		.flags({ token: { type: "string" } })
		.setup(() => "auth");
	const api = defineContext("api")
		.use(auth)
		.setup(() => "api");
	const seen: Array<unknown> = [];
	const observer = defineExtension("observe")
		.use(api)
		.flags({ verbose: { type: "boolean" } })
		.setup((ctx) => {
			const { flags, input } = ctx;
			bindInput(ctx, { flags: { verbose: true, token: "test", name: "Ada" } });
			seen.push([{ ...flags }, input.flags.name, input.sources.flags.name]);
		});
	const other = defineExtension("other").preRun(({ flags, input }) => {
		seen.push([{ ...flags }, input.flags.verbose, input.flags.token]);
	});
	const app = new Crust("cli")
		.provide(auth(), api())
		.extend(observer, other)
		.flags({ name: { type: "string" } })
		.action(({ flags }) => flags.name);
	expect(await run(app, [])).toMatchObject({ result: "Ada" });
	expect(seen).toEqual([
		[{ verbose: true, token: "test" }, "Ada", "bound"],
		[{}, true, "test"],
	]);
});

it("keeps each Extension's context stable while two Extensions observe the same input", async () => {
	const contexts = new Set<object>();
	const inputs = new Set<object>();
	const observe = (id: string) =>
		defineExtension(id)
			.setup((ctx) => {
				contexts.add(ctx);
				inputs.add(ctx.input);
			})
			.postRun((ctx) => {
				contexts.add(ctx);
				inputs.add(ctx.input);
			});
	const app = new Crust("cli").extend(observe("first"), observe("second")).action(() => {});
	expect((await run(app, [])).status).toBe("completed");
	expect(contexts.size).toBe(2);
	expect(inputs.size).toBe(1);
});

it("scopes recovered flags for onError and renderer selection before dispatch", async () => {
	const seen: Array<unknown> = [];
	const server = defineExtension("server")
		.flags({ port: { type: "number", recursive: false } })
		.onError((_, { flags, input }) => {
			seen.push([flags.port, input.flags.port, input.sources.flags.port]);
		})
		.renderer(({ flags, input }) => {
			seen.push([flags.port, input.flags.port, input.sources.flags.port]);
			return undefined;
		});
	const app = new Crust("cli")
		.extend(server)
		.command("child", (cmd) => cmd.flags({ port: { type: "string" } }).action(() => {}));
	expect((await captureExecute(app, ["child", "--port", "auto", "--bad"])).exitCode).toBe(2);
	expect(seen).toEqual([
		[undefined, "auto", "argv"],
		[undefined, "auto", "argv"],
	]);
});

it("does not expose a peer flag when a dynamic declaration omits the name", async () => {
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
	expect(seen).toEqual([undefined, undefined]);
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
