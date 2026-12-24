import { execute, defineCommand } from "crustjs";
import { help, helpCommand } from "crustjs/extensions";

const app = defineCommand("my-cli", { description: "My CLI" })
	.extend(help({ command: helpCommand }))
	.group("Core commands", (g) =>
		g.add(
			defineCommand("deploy", {
				description: "Deploy the app",
				examples: ["my-cli deploy --memory 512M"],
			})
				.flags({ memory: { type: "string", valueName: "bytes", description: "Memory limit" } })
				.action(() => {}),
		),
	)
	.add(defineCommand("doctor", { description: "Check the setup" }).action(() => {}))
	.action(() => {});

await execute(app);
