import { execute, defineCommand } from "crustjs";

const publish = defineCommand("publish")
	.flags({
		// [!code highlight:2]
		token: { type: "string", required: true },
		registry: { type: "string", default: "npm" },
	})
	.action(({ flags, stdout }) => {
		//         ^?
		stdout(`publishing to ${flags.registry}`);
	});

await execute(publish);
