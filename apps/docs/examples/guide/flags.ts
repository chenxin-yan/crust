import { execute, defineCommand } from "crustjs";

const serve = defineCommand("serve")
	.flags({ color: { type: "boolean" }, port: { type: "number" } })
	.action(({ flags, stdout }) => {
		//         ^?
		stdout(`color=${String(flags.color)} port=${String(flags.port)}`);
	});

await execute(serve);
