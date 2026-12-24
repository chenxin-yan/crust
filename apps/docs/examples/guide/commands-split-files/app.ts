import { defineCommand } from "crustjs";
import { help } from "crustjs/extensions";

export const app = defineCommand("my-cli", {
	description: "Print greetings",
}).extend(help());
