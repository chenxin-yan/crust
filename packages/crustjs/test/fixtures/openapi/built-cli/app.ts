import type { AnyCrust } from "../../../../src/index.ts";
import { apiCommand, defineApi } from "../../../../src/openapi/index.ts";

const acme = defineApi({
	command: apiCommand,
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	// The test serves the API locally.
	baseUrl: process.env.ACME_BASE_URL ?? "https://api.acme.test",
});

export const app: AnyCrust = acme.command("acme");
