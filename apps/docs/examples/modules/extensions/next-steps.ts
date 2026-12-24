import { execute, defineCommand } from "crustjs";
import { nextSteps } from "crustjs/extensions";

class NotLoggedInError extends Error {}

const logs = defineCommand("logs", { description: "Stream logs" })
	.flags({ env: { type: "string" } })
	.action(({ stdout }) => stdout("…"));

const login = defineCommand("login", { description: "Log in" })
	.flags({ sso: { type: "boolean" } })
	.action(({ stdout }) => stdout("Logged in"));

const deploy = defineCommand("deploy", { description: "Deploy the app" })
	.use(nextSteps)
	.args({ name: "env", type: "string", required: true })
	.action(async ({ args, ctx, stdout }) => {
		if (!process.env.MY_CLI_TOKEN) {
			throw new NotLoggedInError("Not logged in.");
		}
		stdout(`Deployed to ${args.env}`);
		const steps = await ctx.nextSteps;
		steps.add(logs, { flags: { env: args.env } }, "Follow the logs");
	});

const app = defineCommand("my-cli")
	.extend(
		nextSteps({
			onError(error) {
				return error instanceof NotLoggedInError
					? [{ command: login, input: { flags: { sso: true } }, description: "Log in" }]
					: undefined;
			},
		}),
	)
	.add(deploy, logs, login);

await execute(app);
