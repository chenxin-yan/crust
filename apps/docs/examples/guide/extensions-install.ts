import { execute, Crust, defineCommand } from "crustjs";
import { didYouMean, help, noColor, version } from "crustjs/extensions";

const deploy = defineCommand("deploy", { description: "Deploy the app" }, (command) =>
	command.action(() => {}),
);

export const app = new Crust("my-cli", { version: "0.2.0" })
	.add(deploy)
	// [!code highlight]
	.extend(noColor(), version(), help(), didYouMean());

await execute(app);
