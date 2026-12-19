//#region quick
import { Crust, execute } from "crustjs";

const app = new Crust("hello")
	.flags({ verbose: { type: "boolean", short: "v" } })
	.action(({ flags, stdout }) => stdout(flags.verbose ? "hello!" : "hello"))
	.command("wave", (command) => command.action(({ stdout }) => stdout("o/")));

await execute(app);
//#endregion

//#region context
import { Crust as ContextApp, defineContext, run } from "crustjs";

const api = defineContext("api")
	.flags({ region: { type: "string", default: "us" } })
	.setup(({ flags }) => ({ region: flags.region }));

const contextApp = new ContextApp("my-cli")
	.provide(api())
	.action(async ({ ctx }) => (await ctx.api).region);

const outcome = await run(contextApp, [], { flags: { region: "eu" } });
if (outcome.status === "completed") {
	console.log(outcome.result); // eu
}
//#endregion
