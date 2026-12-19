import { createAuth } from "@crustjs/auth";
import { Crust, defineCommand, execute } from "crustjs";

export const auth = createAuth({
	app: "acme",
	issuer: "https://login.acme.example",
	clientId: "acme-cli",
	apiOrigins: ["https://api.acme.example"],
	scope: "read",
	env: "ACME_TOKEN",
});

export const login = defineCommand("login", { description: "Sign in to Acme" }, (command) =>
	command
		.flags({
			flow: {
				type: "exclusive",
				flags: {
					device: { type: "boolean", description: "Sign in with a code on another device" },
					web: { type: "boolean", description: "Sign in with a browser" },
				},
			},
		})
		.action(({ flags, signal, stderr }) =>
			auth.login({
				flow: flags.flow?.flag === "web" ? "browser" : (flags.flow?.flag ?? "auto"),
				signal,
				onUrl: async ({ url, open }) => {
					stderr(`Sign in at: ${url}`);
					await open();
				},
				onCode: ({ message }) => stderr(message),
				onWarning: () => stderr("No OS keyring found: your login is stored unencrypted."),
			}),
		),
);

export const logout = defineCommand("logout", { description: "Sign out of Acme" }, (command) =>
	command
		.action(async ({ signal, exitCode }) => {
			const result = await auth.logout({ signal });
			if (result.local === "failed" || result.remote === "failed" || result.remote === "unknown") {
				exitCode(1);
			}
			return result;
		})
		.print(({ local, remote }) => `Local login: ${local}. Server revocation: ${remote}.`),
);

export const status = defineCommand("status", { description: "Show the sign-in" }, (command) =>
	command.action(async ({ stdout }) => {
		const { source } = await auth.status();
		stdout(source === "none" ? "Not signed in" : `Signed in (${source})`);
	}),
);

const app = new Crust("acme").add(login, logout, status);
await execute(app);
