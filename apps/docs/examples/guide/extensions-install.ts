import { execute, defineCommand } from "crustjs";
import { didYouMean, help, noColor, version } from "crustjs/extensions";

const deploy = defineCommand("deploy", { description: "Deploy the app" }).action(() => {});

export const app = defineCommand("my-cli", { version: "0.2.0" })
	.add(deploy)
	// [!code highlight]
	.extend(noColor(), version(), help(), didYouMean());

await execute(app);
