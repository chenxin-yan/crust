import { execute, Crust, defineCommand } from "crustjs";
import { completion } from "crustjs/completion";
import { help } from "crustjs/extensions";

const app = new Crust("my-cli", { version: "1.2.3" })
	.extend(help(), completion())
	.add(
		defineCommand("build", (command) =>
			command
				.flags({ target: { type: "string", choices: ["browser", "bun", "node"] } })
				.action(() => {}),
		),
	)
	.action(() => {});

await execute(app);
