import { defineCommand } from "crustjs";

export const combineCommand = defineCommand(
	"combine",
	{ description: "Combine Bun or Node.js binary stages from separate runners into .crust/" },
	(command) =>
		command
			.args({
				name: "stages",
				type: "path",
				required: true,
				variadic: true,
				description: "Stage directories containing manifest.json",
			})
			.action(async ({ args, stdout }) => {
				const { combine } = await import("../combine.ts");
				const result = await combine(process.cwd(), args.stages);
				stdout(`Combined ${result.targets.join(", ")} in ${result.stageDir}`);
				return result;
			}),
);
