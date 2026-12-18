import { execute, Crust } from "crustjs";

const serve = new Crust("serve")
	.flags({ color: { type: "boolean" }, port: { type: "number" } })
	.action(({ flags, stdout }) => {
		//         ^?
		stdout(`color=${String(flags.color)} port=${String(flags.port)}`);
	});

await execute(serve);
