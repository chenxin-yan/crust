import { defineCommand, execute } from "crustjs";
import { json } from "crustjs/extensions";

await execute(
	defineCommand("bench")
		.extend(json())
		.action(() => "ok")
		.print((value) => value),
);
