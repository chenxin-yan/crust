import { execute, defineCommand } from "crustjs";

const wait = defineCommand("wait")
	// [!code highlight]
	.flags({ seconds: { type: "number", required: true } })
	.action(({ flags, stdout }) => {
		const seconds = flags.seconds;
		//    ^?
		stdout(`waiting ${seconds * 1000}ms`);
	});

await execute(wait);
