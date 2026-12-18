import { defineApi } from "crustjs/openapi";

export const api = defineApi({
	spec: new URL("./openapi.json", import.meta.url),
	baseUrl: "https://api.acme.example",
});
