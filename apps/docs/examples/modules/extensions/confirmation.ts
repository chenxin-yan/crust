import { execute, defineCommand } from "crustjs";
import { confirmation } from "crustjs/extensions";

const drop = defineCommand("drop", { description: "Drop the database" })
	.use(confirmation)
	.action(async ({ ctx, stdout }) => {
		const ask = await ctx.confirm;
		await ask("Drop the database?");
		stdout("Dropped");
	});

const app = defineCommand("my-cli").extend(confirmation()).add(drop);

await execute(app);
