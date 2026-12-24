import { describe, expectTypeOf, it } from "vite-plus/test";

import { run } from "../../src/command/run-invocation.ts";
import { defineCommand } from "../../src/index.ts";

const deploy = defineCommand("deploy")
	.flags({ force: { type: "boolean" } })
	.action(() => {});

describe(".group()", () => {
	it("keeps the commands and flags a block registers in the types", async () => {
		const app = defineCommand("app")
			.group("Core", (g) => g.add(deploy).add(defineCommand("logs").action(() => "text")))
			.group("Resources", (g) =>
				g
					.flags({ memory: { type: "string", valueName: "bytes" } })
					.flags({ cpus: { type: "number" } }),
			)
			.action(({ flags }) => {
				expectTypeOf(flags.memory).toEqualTypeOf<string | undefined>();
				expectTypeOf(flags.cpus).toEqualTypeOf<number | undefined>();
			});
		const outcome = await run(app, ["deploy"], { flags: { force: true } });
		expectTypeOf(outcome.status).toEqualTypeOf<"completed" | "handled" | "failed">();
		await run(app, ["logs"]);
	});

	// oxlint-disable-next-line vitest/expect-expect -- the `@ts-expect-error` below is the assertion.
	it("rejects mixing commands and flags in one block", () => {
		defineCommand("app").group("Core", (g) =>
			// @ts-expect-error -- a command group takes no flags
			g.add(deploy).flags({ memory: { type: "string" } }),
		);
		defineCommand("app").group("Resources", (g) =>
			// @ts-expect-error -- a flag group takes no commands
			g.flags({ memory: { type: "string" } }).add(deploy),
		);
		defineCommand("app").group("Core", (g) =>
			// @ts-expect-error -- blocks do not nest
			g.group("Inner", (inner) => inner.add(deploy)),
		);
		const command = defineCommand("x");
		// @ts-expect-error -- a block returns its handle, not the enclosing builder
		command.group("Resources", () => command.flags({ memory: { type: "string" } }));
	});

	// oxlint-disable-next-line vitest/expect-expect -- the `@ts-expect-error` lines below are the assertion.
	it("takes valueName only on flags that take a value", () => {
		defineCommand("app").flags({
			// @ts-expect-error -- a boolean takes no value
			force: { type: "boolean", valueName: "x" },
		});
		defineCommand("app").flags({
			// @ts-expect-error -- a count takes no value
			verbose: { type: "count", valueName: "x" },
		});
	});
});
