import { defineCommand, execute } from "crustjs";

await execute(
	defineCommand("bench")
		.action(() => "ok")
		.print((value) => value),
);
