import { defineCommand, execute } from "../../../../src/index.ts";
import type { AnyCrust } from "../../../../src/index.ts";
import { apiClient } from "../../../../src/openapi/index.ts";

const client = apiClient({
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: process.env.ACME_BASE_URL ?? "https://api.acme.test",
});

export const clientApp: AnyCrust = defineCommand("acme")
	.extend(client)
	.add(
		defineCommand("list-users")
			.use(client)
			.action(async ({ ctx }) => (await ctx.api).call("listUsers"))
			.print((result) => JSON.stringify(result, null, 2)),
	);

if (import.meta.main) {
	await execute(clientApp);
}
