import { execute, defineCommand } from "crustjs";
import { json } from "crustjs/extensions";
import { prompts } from "crustjs/extensions/prompts";

const app = defineCommand("my-cli")
	.extend(json(), prompts())
	.add(
		defineCommand("deploy")
			.args({ name: "service", type: "string", required: true, prompt: "Which service?" })
			.action(({ args, stdout }) => {
				stdout("Deploying...");
				return { id: "dep_42", service: args.service };
			}),
	);

await execute(app);
