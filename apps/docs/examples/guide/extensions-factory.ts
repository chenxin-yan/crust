import { execute, Crust, defineExtension } from "crustjs";

export const banner = defineExtension("acme:banner").factory((extension, text: string = "hello") =>
	extension.preRun((ctx) => ctx.stdout(text)),
);

const app = new Crust("my-cli").extend(banner("welcome")).action(() => {});
await execute(app);
