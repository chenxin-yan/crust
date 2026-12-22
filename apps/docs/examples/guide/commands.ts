import { execute, defineCommand } from "crustjs";

const tool = defineCommand("tool").add(
	defineCommand("build", { description: "Build the project" })
		.flags({ minify: { type: "boolean" } })
		.action(({ flags, stdout }) => {
			stdout(`minify: ${flags.minify ?? false}`);
			//                      ^?
		}),
);

await execute(tool);
