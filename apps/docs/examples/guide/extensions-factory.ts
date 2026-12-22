import { execute, defineCommand, defineExtension } from "crustjs";

export const banner = defineExtension("acme:banner").factory((extension, text: string = "hello") =>
	extension.preRun((ctx) => ctx.stdout(text)),
);

const app = defineCommand("my-cli")
	.extend(banner("welcome"))
	.action(() => {});
await execute(app);
