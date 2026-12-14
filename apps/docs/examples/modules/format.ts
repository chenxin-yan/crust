import { table } from "@crustjs/format";
import { Crust, rendersResult } from "crustjs";
import { json } from "crustjs/extensions";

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
