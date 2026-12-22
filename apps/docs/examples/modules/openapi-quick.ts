import { execute, defineCommand } from "crustjs";
import { json } from "crustjs/extensions";
import { defineApi } from "crustjs/openapi";

// [!code highlight:4]
const api = defineApi({
	spec: new URL("./openapi.json", import.meta.url),
	baseUrl: "https://api.acme.example",
});

const app = defineCommand("acme")
	.extend(json(), api.extension)
	.add(...api.commands);

await execute(app);
