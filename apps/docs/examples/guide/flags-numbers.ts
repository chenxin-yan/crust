import { execute, defineCommand } from "crustjs";

const serve = defineCommand("serve")
	.flags({
		port: { type: "integer", min: 1, max: 65_535, default: 3000 },
		ratio: { type: "number", min: 0, max: 1, default: 0.5 },
		verbose: { type: "count", short: "v" },
	})
	.action(({ flags, stdout }) => {
		//         ^?
		stdout(`port=${flags.port} ratio=${flags.ratio} verbose=${flags.verbose}`);
	});

await execute(serve);
