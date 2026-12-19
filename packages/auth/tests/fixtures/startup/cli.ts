import { execute, Crust, defineCommand } from "crustjs";

import { createAuth } from "../../../src/index.ts";

const auth = createAuth({
	app: "acme",
	issuer: "https://auth.example.com",
	clientId: "cli",
	apiOrigins: ["https://api.example.com"],
});

await execute(
	new Crust("acme").add(
		defineCommand("ping", (command) => command.action(({ stdout }) => stdout("pong"))),
		defineCommand("token", (command) =>
			command.action(async ({ stdout }) => {
				await auth.token().catch((error: unknown) => stdout(String(error)));
			}),
		),
	),
);
