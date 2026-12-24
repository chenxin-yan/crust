import { execute, defineCommand, defineContext } from "crustjs";

const api = defineContext("api").setup(() => ({
	get: (path: string) => `https://api.example.com${path}`,
}));

const status = defineCommand("status")
	.provide(api()) // [!code highlight]
	.use(api) // [!code highlight]
	.action(async ({ ctx, stdout }) => {
		const client = await ctx.api; // [!code highlight]
		//    ^?
		stdout(client.get("/status"));
	});

await execute(status);
