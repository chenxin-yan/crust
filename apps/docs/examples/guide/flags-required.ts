import { execute, Crust } from "crustjs";

const publish = new Crust("publish")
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
