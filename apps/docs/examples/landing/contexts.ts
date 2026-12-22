import {
	execute,
	defineCommand,
	defineContext,
} from "crustjs";

const db = defineContext("db").setup(
	({ defer, stdout }) => {
		stdout("db opened");
		// [!code highlight]
		defer(() => stdout("db closed"));
		return { query: (sql: string) => `${sql}: ok` };
	},
);

const app = defineCommand("query")
	// [!code highlight:2]
	.provide(db())
	.use(db)
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.db).query("select 1"));
		//                ^?
	});

await execute(app);
