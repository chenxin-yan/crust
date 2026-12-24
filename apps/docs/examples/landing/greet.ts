import { execute, defineCommand } from "crustjs";
import { help, schema } from "crustjs/extensions";

const app = defineCommand("greet")
	.extend(help(), schema())
	.args({ name: "name", type: "string", default: "world" })
	.flags({ shout: { type: "boolean", short: "s" } })
	.action(({ args, flags, stdout }) => {
		//        ^?
		//              ^?
		const message = `Hello, ${args.name}!`;
		stdout(flags.shout ? message.toUpperCase() : message);
	});

await execute(app);
