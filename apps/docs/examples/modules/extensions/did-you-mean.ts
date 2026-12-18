import { execute, Crust, defineCommand } from "crustjs";
import { didYouMean } from "crustjs/extensions";

const app = new Crust("my-cli")
	.extend(didYouMean())
	.add(
		defineCommand("deploy", (command) =>
			command.flags({ force: { type: "boolean" } }).action(() => {}),
		),
	);

await execute(app);
