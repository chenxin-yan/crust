import { execute, defineCommand } from "crustjs";

const serve = defineCommand("serve")
	// [!code highlight]
	.flags({ color: { type: "boolean", short: "c", aliases: ["colour"], negatable: true } })
	.action(({ flags, stdout }) => {
		stdout(`color=${String(flags.color)}`);
	});

await execute(serve);
