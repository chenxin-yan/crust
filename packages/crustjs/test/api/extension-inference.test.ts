import type { StandardSchema } from "@crustjs/utils/schema";
import { expect, it } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { bindInput } from "../../src/command/input-binding.ts";
import { run } from "../../src/command/run-invocation.ts";
import { captureExecute } from "../../src/testing/index.ts";

it("exposes local defaults only on the root and global defaults on both commands", async () => {
	const seen: Array<unknown> = [];
	const scope = defineExtension("scope")
		.flags({ quiet: { type: "boolean", default: false } })
		.globalFlags({ verbose: { type: "count" } })
		.preRun(({ flags }) => {
			seen.push([flags.quiet, flags.verbose]);
		})
		.postRun(({ flags }) => {
			seen.push([flags.quiet, flags.verbose]);
		});
	const app = defineCommand("cli")
		.extend(scope)
		.action(() => {})
		.add(defineCommand("child").action(() => {}));
	expect((await run(app, [])).status).toBe("completed");
	expect((await run(app, ["child"])).status).toBe("completed");
	expect(seen).toEqual([
		[false, 0],
		[false, 0],
		[undefined, 0],
		[undefined, 0],
	]);
});

it("keeps child ports out of the root Extension even when both values are numbers", async () => {
	const seen: Array<unknown> = [];
	const server = defineExtension("server")
		.flags({ port: { type: "number" } })
		.preRun(({ flags, input }) => {
			seen.push([flags.port, input.flags.port]);
		})
		.onResult((_, { flags }) => (flags.port === undefined ? undefined : { exitCode: 3 }));
	const app = defineCommand("cli")
		.extend(server)
		.add(
			defineCommand("serial")
				.flags({ port: { type: "number" } })
				.action(({ flags }) => flags.port),
		)
		.add(
			defineCommand("connect")
				.flags({ port: { type: "string" } })
				.action(({ flags }) => flags.port),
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
	const app = defineCommand("cli")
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
	const app = defineCommand("cli")
		.extend(observe("first"), observe("second"))
		.action(() => {});
	expect((await run(app, [])).status).toBe("completed");
	expect(contexts.size).toBe(2);
	expect(inputs.size).toBe(1);
});

it("scopes recovered flags for onError and renderer selection before dispatch", async () => {
	const seen: Array<unknown> = [];
	const server = defineExtension("server", { scope: "root" })
		.flags({ port: { type: "number" } })
		.onError((_, { flags, input }) => {
			seen.push([flags.port, input.flags.port, input.sources.flags.port]);
		})
		.renderer(({ flags, input }) => {
			seen.push([flags.port, input.flags.port, input.sources.flags.port]);
			return undefined;
		});
	const app = defineCommand("cli")
		.extend(server)
		.add(
			defineCommand("child")
				.flags({ port: { type: "string" } })
				.action(() => {}),
		);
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
	expect((await run(defineCommand("cli").extend(observer), [])).status).toBe("completed");
	const supplier = defineExtension("supplier").flags({
		port: {
			type: "string",
			default: "text",
		},
	});
	expect((await run(defineCommand("cli").extend(observer, supplier), [])).status).toBe("completed");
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
		defineCommand("cli")
			.extend(ext)
			.action(({ flags }) => {
				seen.push(flags.toggle);
			}),
		{ argv: ["--toggle"] },
	);
	expect(exitCode).toBe(0);
	expect(seen).toEqual([[true], 42, [true]]);
});
