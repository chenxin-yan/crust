import { execute, Crust } from "crustjs";
import { json } from "crustjs/extensions";
import { prompts } from "crustjs/extensions/prompts";

const app = new Crust("my-cli").extend(json(), prompts()).command("deploy", (cmd) =>
	cmd
		.args({ name: "service", type: "string", required: true, prompt: "Which service?" })
		.action(({ args, stdout }) => {
			stdout("Deploying...");
			return { id: "dep_42", service: args.service };
		}),
);

await execute(app);
