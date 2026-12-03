import { Crust } from "@crustjs/core";
import { mcp } from "@crustjs/mcp";

const app = new Crust("my-cli", { version: "1.2.3" })
	// [!code highlight]
	.extend(mcp())
	.command(
		"deploy",
		{
			description: "Deploy the app",
			mcp: { idempotentHint: true },
		},
		(command) =>
			command
				.args({
					name: "env",
					type: "string",
					required: true,
				})
				.action(({ args }) => ({
					env: args.env,
					status: "live",
				})),
	);

await app.execute();
