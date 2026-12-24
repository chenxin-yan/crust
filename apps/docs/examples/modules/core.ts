//#region quick
import { defineCommand, execute } from "crustjs";

const app = defineCommand("hello")
	.flags({ verbose: { type: "boolean", short: "v" } })
	.action(({ flags, stdout }) => stdout(flags.verbose ? "hello!" : "hello"))
	.add(defineCommand("wave").action(({ stdout }) => stdout("o/")));

await execute(app);
//#endregion

//#region context
import { defineCommand as defineContextCommand, defineContext, run } from "crustjs";

const api = defineContext("api")
	.flags({ region: { type: "string", default: "us" } })
	.setup(({ flags }) => ({ region: flags.region }));

const contextApp = defineContextCommand("my-cli")
	.provide(api())
	.use(api)
	.action(async ({ ctx }) => (await ctx.api).region);

const outcome = await run(contextApp, [], { flags: { region: "eu" } });
if (outcome.status === "completed") {
	console.log(outcome.result); // eu
}
//#endregion
