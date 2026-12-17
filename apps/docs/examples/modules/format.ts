import { table } from "@crustjs/format";
import { Crust } from "crustjs";
import { json } from "crustjs/extensions";

export const users = new Crust("users")
	.extend(json())
	.action(() => [
		{ id: 1, name: "Ada" },
		{ id: 2, name: "Linus" },
	])
	.print((rows) => table(rows, { columns: ["id", "name"] }));
