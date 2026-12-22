import { defineCommand, execute, runCommand } from "crustjs";

const app = defineCommand("service")
	.add(defineCommand("status").action(({ stdout }) => stdout("Ready")))
	.action(async (context) => {
		const outcome = await runCommand(context, ["status"]);
		if (outcome.status === "failed") {
			throw outcome.error;
		}
		context.stdout.write(outcome.stdout);
	});

await execute(app);
