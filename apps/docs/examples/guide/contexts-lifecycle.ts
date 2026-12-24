import { execute, defineCommand, defineContext } from "crustjs";

const database = defineContext("database").setup(({ stdout, defer }) => {
	stdout("database opened");
	defer(() => stdout("database closed")); // [!code highlight]
	return { query: (sql: string) => `${sql}: ok` };
});

const query = defineCommand("query")
	.use(database)
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.database).query("select 1"));
	});

const work = defineCommand("work")
	.provide(database())
	.add(
		defineCommand("ping").action(({ stdout }) => stdout("pong")),
		query,
		defineCommand("fail")
			.use(database)
			.action(async ({ ctx }) => {
				await ctx.database;
				throw new Error("query failed");
			}),
	);

await execute(work);
