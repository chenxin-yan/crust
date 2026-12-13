import { Crust, rendersResult } from "@crustjs/core";
import { json } from "@crustjs/extensions";
import { table } from "@crustjs/format";

export const users = new Crust("users").extend(json()).action(({ stdout }) => {
	const rows = [
		{ id: 1, name: "Ada" },
		{ id: 2, name: "Linus" },
	];
	if (!rendersResult(stdout)) {
		stdout(table(rows, { columns: ["id", "name"] }));
	}
	return rows;
});
