import { configFlags, defineConfig } from "../../../../src/config/index.ts";
import { execute, defineCommand } from "../../../../src/index.ts";

const config = defineConfig({
	name: "acme",
	both: { org: { type: "string", env: "ACME_ORG" } },
});

await execute(
	defineCommand("acme")
		.extend(configFlags(config))
		.add(
			defineCommand("ping").action(({ stdout }) => stdout("pong")),
			defineCommand("show")
				.flags({ org: config.flag("org") })
				.action(({ flags, stdout }) => stdout(`org=${flags.org}`)),
		),
);
