import { execute, Crust, defineCommand } from "crustjs";
import { completion } from "crustjs/completion";

const app = new Crust("my-cli", { version: "1.2.3" })
	.extend(completion())
	.add(
		defineCommand("build", (command) =>
			command
				.flags({ target: { type: "string", choices: ["browser", "bun", "node"] } })
				.action(() => {}),
		),
	)
	.action(() => {});

await execute(app);
