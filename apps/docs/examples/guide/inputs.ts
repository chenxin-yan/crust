import { execute, defineCommand } from "crustjs";

const app = defineCommand("convert")
	.args({ name: "input", type: "string", required: true })
	.flags({ format: { type: "string", default: "html" } })
	.action(({ args, flags, stdout }) => {
		//        ^?
		//              ^?
		stdout(`Converting ${args.input} as ${flags.format}`);
	});

await execute(app);
