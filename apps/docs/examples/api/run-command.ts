import { defineCommand, execute, runCommand } from "crustjs";

const app = defineCommand("service")
	.add(defineCommand("status").action(({ stdout }) => stdout("Ready")))
	.action(async (context) => {
		const outcome = await runCommand(context, ["status"]);
		context.stderr.write(outcome.stderr);
		if (outcome.status === "failed") {
			throw outcome.error;
		}
		context.stdout.write(outcome.stdout);
		context.exitCode(outcome.exitCode);
	});

await execute(app);
