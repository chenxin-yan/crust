import { Crust } from "@crustjs/core";
import { json } from "@crustjs/extensions";
import { defineApi } from "@crustjs/openapi";

// [!code highlight:4]
const api = defineApi({
	spec: new URL("./openapi.json", import.meta.url),
	baseUrl: "https://api.acme.example",
});

const app = new Crust("acme")
	.extend(json(), api.extension)
	.add(...api.commands);

await app.execute();
