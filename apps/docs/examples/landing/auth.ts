import { createAuth } from "@crustjs/auth";
import { Crust } from "@crustjs/core";

// [!code highlight:8]
const auth = createAuth({
	app: "acme",
	issuer: "https://login.acme.example",
	clientId: "acme-cli",
	apiOrigins: ["https://api.acme.example"],
	env: "ACME_TOKEN",
	strict: true,
});

const app = new Crust("acme")
	.command("login", (command) =>
		command.action(({ signal, stderr }) =>
			auth.login({
				signal,
				onUrl: async ({ url, open }) => {
					stderr(`Sign in at: ${url}`);
					await open();
				},
				onCode: ({ message }) => stderr(message),
			}),
		),
	)
	.command("status", (command) =>
		command.action(async ({ stdout }) => {
			const { source } = await auth.status();
			//      ^?
			stdout(
				source === "none"
					? "Not signed in"
					: `Signed in (${source})`,
			);
		}),
	);

await app.execute();
