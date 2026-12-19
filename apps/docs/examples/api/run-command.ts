import { Crust, execute, runCommand } from "crustjs";

const app = new Crust("service")
	.command("status", (command) => command.action(({ stdout }) => stdout("Ready")))
	.action(async (context) => {
		const outcome = await runCommand(context, ["status"]);
		if (outcome.status === "failed") {
			throw outcome.error;
		}
		context.stdout.write(outcome.stdout);
	});

await execute(app);
