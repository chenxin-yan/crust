import { describe, expect, it } from "vite-plus/test";

import { contextSources, defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { snapshot } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import { unwrap } from "../support/helpers.ts";

describe("Context scope", () => {
	it("resolves a shared command against each completed path and isolates concurrent overrides", async () => {
		const region = defineContext("region").setup(() => "default");
		const defaults = defineExtension("defaults").provide(region());
		const read = defineCommand("read")
			.use(region)
			.action(({ ctx }) => ctx.region);
		const group = defineCommand("group").add(read).provide(region.of("group"));
		const base = defineCommand("cli")
			.use(region)
			.action(({ ctx }) => ctx.region)
			.add(read, group);
		const early = base.provide(region.of("root")).extend(defaults);
		const late = base.extend(defaults).provide(region.of("root"));

		expect(await unwrap(run(base.extend(defaults), []))).toMatchObject({ result: "default" });
		for (const app of [early, late]) {
			const outcomes = await Promise.all([
				unwrap(run(app, [])),
				unwrap(run(app, ["read"])),
				unwrap(run(app, ["group", "read"])),
				unwrap(run(app, ["group", "read"], {}, { provide: [region.of("call")] })),
			]);
			expect(outcomes).toMatchObject([
				{ result: "root" },
				{ result: "root" },
				{ result: "group" },
				{ result: "call" },
			]);
		}
	});

	it("exposes only instance demands to adapters, even with a larger same-id Extension installed", async () => {
		const region = defineContext("region").setup(() => "default");
		const hidden = defineContext("hidden")
			.flags({ token: { type: "string", required: true } })
			.setup(() => {
				throw new Error("unused provider");
			});
		const requested = defineExtension("region").provide(region());
		const installed = requested.provide(hidden());
		const selected = region.of("call");
		const app = defineCommand("cli")
			.use(requested)
			.action(({ ctx }) => ({
				keys: Object.keys(ctx),
				sources: ctx[contextSources]?.map((source) => source === selected),
			}))
			.extend(installed);

		expect((await snapshot(app)).flags).toEqual({});
		expect(await unwrap(run(app, [], {}, { provide: [selected] }))).toMatchObject({
			result: { keys: ["region"], sources: [true] },
		});
	});

	it("checks a shadowed dependency only where its provider is introduced or consumed", async () => {
		const rootConfig = defineContext("config")
			.flags({ region: { type: "string" } })
			.setup(({ flags }) => flags.region);
		const localConfig = defineContext("config")
			.flags({ zone: { type: "string" } })
			.setup(({ flags }) => flags.zone);
		const service = defineContext("service")
			.use(rootConfig)
			.setup(({ ctx }) => ctx.config);
		const root = defineCommand("cli").provide(rootConfig(), service());
		const child = defineCommand("child").provide(localConfig());
		const app = root.add(child.use(localConfig).action(({ ctx }) => ctx.config));

		expect(await unwrap(run(app, ["child"], { flags: { zone: "east" } }))).toMatchObject({
			result: "east",
		});
		expect(
			await unwrap(run(app, ["child"], {}, { provide: [localConfig.of("west")] })),
		).toMatchObject({ result: "west" });

		// An invocation-wide replacement must not force an unused service's dependencies
		// through the shadowing command's unrelated flag schema.
		expect(
			await unwrap(run(app, ["child"], { flags: { zone: "east" } }, { provide: [service()] })),
		).toMatchObject({ result: "east" });

		const conflict = { details: { name: "config", reason: "context-flags-not-parsed" } };
		await expect(snapshot(root.add(child.use(service)))).rejects.toMatchObject(conflict);
		await expect(snapshot(root.add(child.provide(service())))).rejects.toMatchObject(conflict);
	});

	it("detects a cycle introduced by a descendant before acquiring either provider", async () => {
		let setups = 0;
		const service = defineContext("service").setup(() => ++setups);
		const config = defineContext("config")
			.use(service)
			.setup(() => ++setups);
		const replacement = defineContext("service")
			.use(config)
			.setup(() => ++setups);
		const app = defineCommand("cli")
			.provide(config(), service())
			.add(defineCommand("broken").provide(replacement()));

		await expect(snapshot(app)).rejects.toMatchObject({
			code: "DEFINITION",
			message: expect.stringContaining("cli broken"),
			details: { reason: "context-cycle" },
		});
		expect(setups).toBe(0);
	});

	it("checks duplicate and transitive invocation providers before running hooks", async () => {
		const service = defineContext("service").setup(() => "ok");
		const config = defineContext("config").setup(() => "missing");
		const replacement = defineContext("service")
			.use(config)
			.setup(({ ctx }) => ctx.config);
		let setups = 0;
		const observer = defineExtension("observer").setup(() => {
			setups++;
		});
		const app = defineCommand("cli")
			.use(service)
			.provide(service())
			.extend(observer)
			.action(({ ctx }) => ctx.service);

		await expect(
			unwrap(run(app, [], {}, { provide: [service(), service()] })),
		).rejects.toMatchObject({
			details: { name: "service", reason: "duplicate-owner" },
		});
		await expect(unwrap(run(app, [], {}, { provide: [replacement()] }))).rejects.toMatchObject({
			details: { name: "config", reason: "missing-context" },
		});
		expect(setups).toBe(0);
	});
});
