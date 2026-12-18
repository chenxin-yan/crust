import { execute, Crust } from "crustjs";

const copy = new Crust("copy")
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
