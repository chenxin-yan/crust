import { Crust, defineExtension, execute } from "crustjs";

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

const app = new Crust("tool")
	.extend(server)
	.action(() => {})
	.command("serial", (cmd) =>
		cmd.flags({ port: { type: "number" } }).action(({ flags }) => flags.port),
	);

await execute(app);
