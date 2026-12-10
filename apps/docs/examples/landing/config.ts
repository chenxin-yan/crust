import { defineConfig } from "@crustjs/config";
import { Crust } from "@crustjs/core";

const config = defineConfig({
	name: "acme",
	// [!code highlight:6]
	both: {
		region: {
			type: "string",
			choices: ["us", "eu"],
			default: "us",
		},
	},
	command: true,
});

const app = new Crust("acme")
	.extend(config.extension)
	.command("deploy", (command) =>
		command
			.flags({ region: config.flag("region") })
			.action(({ flags, stdout }) => {
				stdout(`deploying to ${flags.region}`);
				//                           ^?
			}),
	);

await app.execute();
