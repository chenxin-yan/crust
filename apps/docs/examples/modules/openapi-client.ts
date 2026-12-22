import { defineCommand, execute } from "crustjs";
import { apiClient } from "crustjs/openapi";

const client = apiClient({
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://api.acme.example/v1",
});

const whoami = defineCommand("whoami")
	.extend(client)
	.use(client)
	.action(async ({ ctx }) => (await ctx.api).call("getUser", { path: { id: "me" } }))
	.print((user) => JSON.stringify(user));

await execute(whoami);
