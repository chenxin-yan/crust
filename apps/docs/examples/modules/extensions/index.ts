import { defineCommand } from "crustjs";
import { didYouMean, help, noColor, updateNotifier, version } from "crustjs/extensions";

export const app = defineCommand("my-cli", { version: "0.2.0" }).extend(
	noColor(),
	version(),
	help(),
	didYouMean(),
	updateNotifier({ packageName: "my-cli" }),
);
