import { execute, defineCommand, defineContext } from "crustjs";

const config = defineContext("config").setup(() => ({ region: "eu" }));
const api = defineContext("api")
	.use(config) // [!code highlight]
	.setup(async ({ ctx }) => {
		const { region } = await ctx.config; // [!code highlight]
		//                           ^?
		return { get: (path: string) => `https://${region}.api.example.com${path}` };
	});

const app = defineCommand("app")
	.provide(config(), api())
	.add(
		defineCommand("regions")
			.use(api)
			.action(async ({ ctx, stdout }) => {
				stdout((await ctx.api).get("/regions"));
			}),
	);

await execute(app);
