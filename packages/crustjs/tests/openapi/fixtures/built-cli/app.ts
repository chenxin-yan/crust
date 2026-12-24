import { defineCommand } from "../../../../src/index.ts";
import type { AnyCrust } from "../../../../src/index.ts";
import { defineApi } from "../../../../src/openapi/index.ts";

const acme = defineApi({
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	// The test serves the API locally.
	baseUrl: process.env.ACME_BASE_URL ?? "https://api.acme.test",
});

export const app: AnyCrust = defineCommand("acme")
	.extend(acme.extension)
	.add(...acme.commands);
