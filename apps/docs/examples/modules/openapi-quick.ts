import { defineCommand, execute } from "crustjs";
import { json } from "crustjs/extensions";
import { apiCommand, defineApi } from "crustjs/openapi";

// [!code highlight:5]
const api = defineApi({
	spec: new URL("./openapi.json", import.meta.url),
	baseUrl: "https://api.acme.example",
	command: apiCommand,
});

const app = api.command(defineCommand("acme").extend(json()));

await execute(app);
