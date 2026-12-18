import { execute, Crust } from "crustjs";
import { help } from "crustjs/extensions";
import { skills } from "crustjs/skills";

const app = new Crust("my-cli", {
	description: "Manage deployments",
	version: "1.2.3",
})
	// [!code highlight]
	.extend(help(), skills())
	.command(
		"deploy",
		{ description: "Deploy the app" },
		(command) =>
			command.action(({ stdout }) => stdout("Deployed")),
	);

await execute(app);
