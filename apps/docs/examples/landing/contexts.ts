import { execute, Crust, defineContext } from "crustjs";

const db = defineContext("db").setup(
	({ defer, stdout }) => {
		stdout("db opened");
		// [!code highlight]
		defer(() => stdout("db closed"));
		return { query: (sql: string) => `${sql}: ok` };
	},
);

const app = new Crust("query")
	// [!code highlight]
	.provide(db())
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.db).query("select 1"));
		//                ^?
	});

await execute(app);
