import { defineCommand } from "crustjs";
import { completion } from "crustjs/completion";

async function branches(): Promise<Array<string>> {
	return ["main", "next", "release"];
}

export const app = defineCommand("my-cli", { version: "1.2.3" })
	.extend(completion())
	.add(
		defineCommand("checkout")
			.args({
				name: "branch",
				type: "string",
				required: true,
				complete: async (typed) => (await branches()).filter((name) => name.startsWith(typed)),
			})
			.action(() => {}),
	);
