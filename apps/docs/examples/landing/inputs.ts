import { execute, Crust } from "crustjs";

const app = new Crust("convert")
	// [!code highlight:2]
	.args({ name: "input", type: "string", required: true })
	.flags({ to: { type: "string", default: "html" } })
	.action(({ args, flags, stdout }) => {
		stdout(`Converting ${args.input} as ${flags.to}`);
		//                        ^?
		//                                          ^?
	});

await execute(app);
