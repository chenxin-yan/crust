//#region quick
import { run, Crust } from "@crustjs/core";

const app = new Crust("hello")
	.flags({ verbose: { type: "boolean", short: "v" } })
	.action(({ flags, stdout }) => stdout(flags.verbose ? "hello!" : "hello"))
	.command("wave", (command) => command.action(({ stdout }) => stdout("o/")));

const outcome = await run(app, [], { flags: { verbose: true } });
console.log(outcome.stdout); // => hello!
//#endregion

//#region context
import { Crust as ContextApp, defineContext, defineFlag } from "@crustjs/core";

const apiKey = defineFlag({ type: "string", required: true });
const api = defineContext("api")
	.flags({ "api-key": apiKey })
	.setup(({ flags }) => ({
		apiKey: flags["api-key"],
	}));

const contextApp = new ContextApp("my-cli")
	.provide(api())
	.action(async ({ ctx, stdout }) => stdout((await ctx.api).apiKey));

const contextOutcome = await run(contextApp, [], { flags: { "api-key": "secret" } });
console.log(contextOutcome.stdout); // => secret
//#endregion
