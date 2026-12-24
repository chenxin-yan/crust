import { execute, defineCommand, defineContext } from "crustjs";

const api = defineContext("api").setup(() => ({
	get: (path: string) => `https://api.example.com${path}`,
}));

//#region use
const health = defineCommand("health")
	// [!code highlight]
	.use(api)
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.api).get("/health"));
	});

const app = defineCommand("app").provide(api()).add(health);

await execute(app);
//#endregion

//#region group
const tools = defineCommand("tools").add(health);

export const toolsApp = defineCommand("app").add(tools).provide(api());
//#endregion

// Checked but not rendered: declare reads before the action, supply before execution.
function misordered() {
	return defineCommand("status")
		.provide(api())
		.action(({ ctx }) => {
			// @ts-expect-error `.provide()` does not expose `ctx.api` to the action
			return Boolean(ctx.api);
		})
		.use(api);
}
function unprovided() {
	// @ts-expect-error `tools` forwards the `api` demand of `health`, and nothing provides it
	return execute(defineCommand("app").add(tools));
}

export { misordered, unprovided };
