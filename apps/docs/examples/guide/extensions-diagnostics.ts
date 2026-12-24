import { execute, defineCommand, defineExtension } from "crustjs";

const doctor = defineCommand("doctor").action(({ rootCommand, stdout }) =>
	stdout(`checking ${rootCommand.meta.name}`),
);

export const diagnostics = defineExtension("acme:diagnostics").add(doctor); // [!code highlight]

const app = defineCommand("my-cli").extend(diagnostics);
await execute(app);
