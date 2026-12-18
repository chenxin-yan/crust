import { defineConfig } from "../../../../src/config/index.ts";
import { execute, Crust, defineCommand } from "../../../../src/index.ts";

const config = defineConfig({
	name: "acme",
	both: { org: { type: "string", env: "ACME_ORG" } },
});

await execute(
	new Crust("acme").extend(config.extension).add(
		defineCommand("ping", (command) => command.action(({ stdout }) => stdout("pong"))),
		defineCommand("show", (command) =>
			command
				.flags({ org: config.flag("org") })
				.action(({ flags, stdout }) => stdout(`org=${flags.org}`)),
		),
	),
);
