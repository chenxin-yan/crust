import { execute, defineCommand } from "crustjs";
import { help } from "crustjs/extensions";
import { skills } from "crustjs/skills";

const app = defineCommand("my-cli", {
	description: "Manage deployments",
	version: "1.2.3",
})
	// [!code highlight]
	.extend(help(), skills())
	.add(
		defineCommand("deploy", {
			description: "Deploy the app",
		}).action(({ stdout }) => stdout("Deployed")),
	);

await execute(app);
