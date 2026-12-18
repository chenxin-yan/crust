import { execute, Crust, defineCommand, defineExtension } from "crustjs";

const doctor = defineCommand("doctor", (command) =>
	command.action(({ rootCommand, stdout }) => stdout(`checking ${rootCommand.meta.name}`)),
);

export const diagnostics = defineExtension("acme:diagnostics").add(doctor); // [!code highlight]

const app = new Crust("my-cli").extend(diagnostics);
await execute(app);
