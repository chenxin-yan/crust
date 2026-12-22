import { execute, defineCommand } from "crustjs";

const run = defineCommand("run")
	.args(
		{ name: "task", type: "string", required: true },
		{ name: "packages", type: "string", variadic: true },
		// [!code highlight]
		{ name: "extra", type: "string", variadic: "afterDoubleDash" },
	)
	.action(({ args, stdout }) => {
		const extra = args.extra;
		//    ^?
		stdout(`${args.task} in ${args.packages.join(", ")}: ${extra?.join(" ") ?? "(not supplied)"}`);
	});

await execute(run);
