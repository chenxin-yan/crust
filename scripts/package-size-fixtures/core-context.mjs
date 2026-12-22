// The first Context brings the resolver into a finished CLI without any Extensions.
import { defineCommand, execute, defineContext } from "crustjs";

const greeting = defineContext("greeting").setup(() => "Hello");
const app = defineCommand("probe")
	.provide(greeting())
	.use(greeting)
	.action(async ({ ctx, stdout }) => stdout(await ctx.greeting));

await execute(app);
