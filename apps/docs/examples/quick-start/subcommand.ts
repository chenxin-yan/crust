import { defineCommand } from "crustjs";

export const app = defineCommand("my-cli")
	//#region add
	.add(
		defineCommand("build")
			.flags({ minify: { type: "boolean", description: "Minify output" } })
			.action(({ flags, stdout }) => stdout(`minify: ${flags.minify ?? false}`)),
	)
	//#endregion
	.args({ name: "name", type: "string", default: "world" })
	.action(({ args, stdout }) => stdout(`Hello, ${args.name}!`));
