import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { Equal, Expect } from "../support/helpers.ts";
const text = defineContext("db").setup(() => "text");
const numeric = defineContext("db").setup(() => 42);
const root = defineCommand("cli").provide(text());

root.add(
	defineCommand("unsafe")
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase())
		// @ts-expect-error The stored action still requires a string.
		.provide(numeric()),
);
root.add(
	defineCommand("before")
		.provide(numeric())
		.use(numeric)
		.action(async ({ ctx }) => {
			type _value = Expect<Equal<Awaited<typeof ctx.db>, number>>;
			return (await ctx.db).toFixed();
		}),
);
root.add(
	defineCommand("compatible")
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase())
		.provide(text.of("child")),
);
root.add(
	defineCommand("replace")
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase())
		.action(async ({ ctx }) => (await ctx.db).length)
		// @ts-expect-error Replacing the action still binds its current Context contract.
		.provide(numeric()),
);

// Local transitions must retain the action obligation; it is not an app-wide hook demand.
root.add(
	defineCommand("transitions")
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase())
		.args({ name: "input", type: "string" })
		.flags({ verbose: { type: "boolean" } })
		.add(
			defineCommand("nested")
				.provide(numeric())
				.use(numeric)
				.action(async ({ ctx }) => (await ctx.db).toFixed()),
		)
		// @ts-expect-error Adding descendants must not erase this command's action requirement.
		.provide(numeric()),
);

defineCommand("cli")
	.provide(text())
	.use(text)
	.action(async ({ ctx }) => (await ctx.db).toUpperCase())
	.add(
		defineCommand("local")
			.provide(numeric())
			.use(numeric)
			.action(async ({ ctx }) => (await ctx.db).toFixed()),
	);

// A never-returning action must retain the same Context obligations.
root.add(
	defineCommand("sync-throw")
		.use(text)
		.action(({ ctx }) => {
			void ctx.db;
			throw new Error("unavailable");
		}),
);
root.add(
	defineCommand("sync-throw-no-ctx").action(() => {
		throw new Error("unavailable");
	}),
);
root.add(
	defineCommand("async-throw")
		.use(text)
		.action(async ({ ctx }) => {
			await ctx.db;
			throw new Error("unavailable");
		}),
);
root.add(
	defineCommand("async-throw-no-ctx").action(async () => {
		throw new Error("unavailable");
	}),
);

const throwingDefinition = defineCommand("throwing")
	.use(text)
	.action(async ({ ctx }) => {
		await ctx.db;
		throw new Error("unavailable");
	});
const syncThrowingDefinition = defineCommand("sync-throwing")
	.use(text)
	.action(({ ctx }) => {
		void ctx.db;
		throw new Error("unavailable");
	});
root.add(throwingDefinition, syncThrowingDefinition);
root.extend(defineExtension("throwing").add(throwingDefinition));

// A never-returning action still binds its Context contract.
// @ts-expect-error -- db is not provided
void run(defineCommand("cli").add(throwingDefinition), []);
// @ts-expect-error -- db is provided with the wrong value type
defineCommand("cli").provide(numeric()).add(throwingDefinition);
const inline = defineCommand("throwing")
	.use(text)
	.action(async () => {
		throw new Error("unavailable");
	});
// @ts-expect-error -- the inline .use(text) demand needs a string db
defineCommand("cli").provide(numeric()).add(inline);
root.add(
	defineCommand("throw-then-provide")
		.use(text)
		.action(async ({ ctx }) => {
			(await ctx.db).toUpperCase();
			throw new Error("unavailable");
		})
		// @ts-expect-error The stored action still requires a string.
		.provide(numeric()),
);
