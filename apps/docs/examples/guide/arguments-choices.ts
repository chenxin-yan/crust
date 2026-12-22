import { execute, defineCommand } from "crustjs";

const run = defineCommand("run")
	// [!code highlight]
	.args({ name: "runtime", type: "string", choices: ["bun", "node"] })
	.action(({ args, stdout }) => {
		const runtime = args.runtime;
		//    ^?
		stdout(`runtime: ${runtime}`);
	});

await execute(run);
