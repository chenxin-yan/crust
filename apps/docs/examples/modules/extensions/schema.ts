import { execute, defineCommand } from "crustjs";
import { schema } from "crustjs/extensions";
import { z } from "zod";

const app = defineCommand("my-cli")
	.extend(schema())
	.add(
		defineCommand("deploy", { description: "Deploy the app" })
			.args({ name: "target", type: "string", required: true, choices: ["staging", "prod"] })
			.result(z.object({ id: z.string() }))
			.action(({ args }) => ({ id: `dep_${args.target}` })),
	);

await execute(app);
