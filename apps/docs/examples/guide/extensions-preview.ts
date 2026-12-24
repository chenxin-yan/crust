import { execute, defineCommand, defineExtension } from "crustjs";

export const preview = defineExtension("acme:preview")
	.globalFlags({ preview: { type: "boolean", description: "Show the plan" } })
	.handle("preview", (ctx) => ctx.stdout("nothing changed")); // [!code highlight]

const app = defineCommand("deploy")
	.extend(preview)
	.action(({ stdout }) => stdout("deployed"));
await execute(app);
