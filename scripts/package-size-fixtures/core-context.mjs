// The first Context brings the resolver into a finished CLI without any Extensions.
import { Crust, defineContext } from "crustjs";

const greeting = defineContext("greeting").setup(() => "Hello");
await new Crust("probe")
	.provide(greeting())
	.action(async ({ ctx, stdout }) => stdout(await ctx.greeting))
	.execute();
