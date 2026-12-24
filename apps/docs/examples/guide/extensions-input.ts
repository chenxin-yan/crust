import { defineCommand, defineExtension, execute } from "crustjs";

const server = defineExtension("app:server")
	.flags({ port: { type: "number" } })
	.globalFlags({ quiet: { type: "boolean", default: false } })
	.preRun(({ flags, input, stderr }) => {
		if (flags.quiet) {
			return;
		}
		if (flags.port !== undefined) {
			stderr(`server: ${flags.port.toFixed()}`);
		} else if (typeof input.flags.port === "number") {
			stderr(`serial: ${input.flags.port}`);
		}
	});

const app = defineCommand("tool")
	.extend(server)
	.action(() => {})
	.add(
		defineCommand("serial")
			.flags({ port: { type: "number" } })
			.action(({ flags }) => flags.port),
	);

await execute(app);
