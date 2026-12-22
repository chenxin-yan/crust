import { execute, defineCommand } from "crustjs";
import { updateNotifier } from "crustjs/extensions";

const app = defineCommand("my-cli", { version: "1.2.3" })
	.extend(
		updateNotifier({
			packageName: "my-cli",
			updateCommand: { scope: "global" },
		}),
	)
	.action(({ stdout }) => stdout("Done"));

await execute(app);
