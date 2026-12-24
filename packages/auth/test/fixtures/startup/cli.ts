import { execute, defineCommand } from "crustjs";

import { createAuth } from "../../../src/index.ts";

const auth = createAuth({
	app: "acme",
	issuer: "https://auth.example.com",
	clientId: "cli",
	apiOrigins: ["https://api.example.com"],
});

await execute(
	defineCommand("acme").add(
		defineCommand("ping").action(({ stdout }) => stdout("pong")),
		defineCommand("token").action(async ({ stdout }) => {
			await auth.token().catch((error: unknown) => stdout(String(error)));
		}),
	),
);
