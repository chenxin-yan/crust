import { table } from "@crustjs/format";
import { defineCommand } from "crustjs";
import { json } from "crustjs/extensions";

export const users = defineCommand("users")
	.extend(json())
	.action(() => [
		{ id: 1, name: "Ada" },
		{ id: 2, name: "Linus" },
	])
	.print((rows) => table(rows, { columns: ["id", "name"] }));
