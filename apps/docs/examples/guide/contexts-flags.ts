import { execute, defineCommand, defineContext } from "crustjs";

const api = defineContext("api")
	.flags({ "api-url": { type: "string", default: "https://api.example.com" } }) // [!code highlight]
	.setup(({ flags }) => ({
		//       ^?
		get: (path: string) => `${flags["api-url"]}${path}`,
	}));

const status = defineCommand("status")
	.use(api) // [!code highlight]
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.api).get("/status"));
	});
const version = defineCommand("version").action(({ stdout }) => stdout("1.0.0"));

const app = defineCommand("app")
	.provide(api())
	.add(
		status,
		version,
		defineCommand("deploy")
			.use(api)
			.action(async ({ ctx, stdout }) => {
				stdout((await ctx.api).get("/deploy"));
			}),
	);

await execute(app);
