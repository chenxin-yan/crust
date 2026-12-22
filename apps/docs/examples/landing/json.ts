import { execute, defineCommand } from "crustjs";
import { json, schema } from "crustjs/extensions";

const app = defineCommand("my-cli")
	// [!code highlight]
	.extend(json(), schema())
	.add(
		defineCommand("deploy")
			.args({ name: "env", type: "string", required: true })
			.action(({ args }) => ({
				env: args.env,
				status: "live",
			})),
	);

await execute(app);
