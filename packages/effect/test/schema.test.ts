import { snapshot as snapshotApp, run, defineCommand } from "crustjs";
import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { standardSchema } from "../src/schema.ts";

const Status = Schema.Struct({ id: Schema.Finite, state: Schema.Literals(["up", "down"]) });

describe("standardSchema", () => {
	it("publishes a command's output as JSON Schema and fails a result that does not match with OUTPUT", async () => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a state outside the schema's literals, as an action returning an unchecked API response would hand over
		const broken: typeof Status.Type = { id: 1, state: "sideways" as never };
		const app = defineCommand("cli")
			.result(standardSchema(Status))
			.flags({ broken: { type: "boolean" } })
			.action(({ flags }) => (flags.broken ? broken : { id: 1, state: "up" as const }));

		expect((await snapshotApp(app)).outputSchema).toMatchObject({
			type: "object",
			properties: { id: { type: "number" }, state: { enum: ["up", "down"] } },
			required: ["id", "state"],
		});
		expect(await run(app, [])).toMatchObject({
			status: "completed",
			result: { id: 1, state: "up" },
		});
		expect(await run(app, [], { flags: { broken: true } })).toMatchObject({
			status: "failed",
			error: { code: "OUTPUT", details: { issues: [{ path: "state" }] } },
		});
	});

	it("validates an argument and a flag and publishes the JSON Schema of what each accepts", async () => {
		const app = defineCommand("cli")
			.args({ name: "level", schema: standardSchema(Schema.Literals(["low", "high"])) })
			.flags({ port: { type: "string", schema: standardSchema(Schema.FiniteFromString) } })
			.action(({ args, flags }) => ({ level: args.level, port: flags.port }));

		const snapshot = await snapshotApp(app);
		expect(snapshot.args[0]?.inputSchema).toMatchObject({ enum: ["low", "high"] });
		expect(snapshot.flags.port?.inputSchema).toMatchObject({ type: "string" });
		expect(await run(app, [], { args: { level: "high" }, flags: { port: "8080" } })).toMatchObject({
			status: "completed",
			result: { level: "high", port: 8080 },
		});
		expect(
			await run(app, [], { args: { level: "high" }, flags: { port: "eighty" } }),
		).toMatchObject({
			status: "failed",
			error: { code: "VALIDATION", details: { issues: [{ path: "flags.port" }] } },
		});
	});

	it("passes its options to the validator", async () => {
		const loose = standardSchema(Status);
		const strict = standardSchema(Status, { parseOptions: { onExcessProperty: "error" } });
		const value = { id: 1, state: "up", extra: true };

		expect(await loose["~standard"].validate(value)).toEqual({ value: { id: 1, state: "up" } });
		expect(await strict["~standard"].validate(value)).toMatchObject({
			issues: [{ path: ["extra"] }],
		});
	});
});
