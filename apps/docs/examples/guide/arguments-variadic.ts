import { execute, defineCommand } from "crustjs";

const copy = defineCommand("copy")
	.args(
		{ name: "destination", type: "path", required: true },
		// [!code highlight]
		{ name: "files", type: "path", variadic: true },
	)
	.action(({ args, stdout }) => {
		const files = args.files;
		//    ^?
		stdout(`${files.length} files to ${args.destination}`);
	});

await execute(copy);
