import { Crust } from "crustjs";
import { json, schema, search } from "crustjs/extensions";

const app = new Crust("my-cli")
	// [!code highlight]
	.extend(json(), schema(), search())
	.command("deploy", (command) =>
		command
			.args({ name: "env", type: "string", required: true })
			.action(({ args }) => ({
				env: args.env,
				status: "live",
			})),
	);

await app.execute();
