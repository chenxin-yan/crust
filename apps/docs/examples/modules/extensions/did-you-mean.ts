import { execute, defineCommand } from "crustjs";
import { didYouMean } from "crustjs/extensions";

const app = defineCommand("my-cli")
	.extend(didYouMean())
	.add(
		defineCommand("deploy")
			.flags({ force: { type: "boolean" } })
			.action(() => {}),
	);

await execute(app);
