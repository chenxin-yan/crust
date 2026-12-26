import { defineCommand, execute } from "crustjs";

const toast = defineCommand("toast", {
	description: "Make a slice of toast",
	version: "1.0.0",
})
	.args({
		name: "level",
		type: "string",
		choices: ["light", "golden", "burnt"],
		required: true,
	})
	.flags({ butter: { type: "boolean", default: false } })
	.action(({ args, flags }) => ({
		//        ^?
		//              ^?
		...args,
		butter: flags.butter,
	}))
	.print(
		({ level, butter }) =>
			`${level} toast${butter ? " with butter" : ""}`,
	);

await execute(toast);
