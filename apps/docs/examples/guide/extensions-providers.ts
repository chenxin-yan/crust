import { execute, defineCommand, defineContext, defineExtension } from "crustjs";

const logger = defineContext("logger").setup(({ stdout }) => ({ info: stdout }));

export const logging = defineExtension("acme:logging")
	.provide(logger()) // [!code highlight]
	.use(logger) // [!code highlight]
	.postRun(async ({ ctx }, outcome) => {
		(await ctx.logger).info(`outcome: ${outcome.status}`);
		//         ^?
	});

const app = defineCommand("my-cli")
	.extend(logging)
	.action(({ stdout }) => stdout("ready"));
await execute(app);
