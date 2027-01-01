import { defineCommand, defineDiagnostic, execute } from "crustjs";
import { json } from "crustjs/extensions";

const partial = defineDiagnostic("PARTIAL", (limit: number) => ({
	level: "notice",
	message: "More results",
	details: { limit },
}));

await execute(
	defineCommand("bench")
		.extend(json())
		.action(({ report }) => {
			report(partial(1));
			return "ok";
		})
		.print((value) => value),
);
