import { defineCommand } from "crustjs";

import { measureCommand } from "../telemetry.ts";

export const combineCommand = defineCommand("combine", {
	description: "Combine Bun or Node.js binary stages from separate runners into .crust/",
})
	.args({
		name: "stages",
		type: "path",
		required: true,
		variadic: true,
		description: "Stage directories containing manifest.json",
	})
	.action(async ({ args, stdout, signal }) => {
		measureCommand(signal).stage = "combine";
		const { combine } = await import("../combine.ts");
		const result = await combine(process.cwd(), args.stages);
		stdout(`Combined ${result.targets.join(", ")} in ${result.stageDir}`);
		return result;
	});
