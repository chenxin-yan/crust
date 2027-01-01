import { defineCommand, defineError, execute } from "crustjs";
import { json } from "crustjs/extensions";

const Missing = defineError("MISSING", (id: string) => ({
	message: "Not found",
	details: { id },
	exitCode: 3,
}));

await execute(
	defineCommand("bench")
		.extend(json())
		.action(() => {
			throw new Missing("a");
		}),
);
