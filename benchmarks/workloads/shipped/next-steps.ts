import { defineCommand, execute } from "crustjs";
import { nextSteps } from "crustjs/extensions";

await execute(
	defineCommand("bench")
		.extend(nextSteps())
		.use(nextSteps)
		.action(async ({ ctx }) => {
			(await ctx.nextSteps).add("bench status");
			return "ok";
		})
		.print((value) => value),
);
