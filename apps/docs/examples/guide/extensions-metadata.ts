import { run, Crust, defineExtension } from "@crustjs/core";

// [!code highlight]
export const stamp = defineExtension<"version">("acme:stamp").preRun((ctx) => {
	ctx.stdout(`version ${ctx.rootCommand.meta.version}`);
	//                                         ^?
});

// new Crust("my-cli").extend(stamp);
// Type error (FIX_ROOT_META): Extension requires root metadata "version"; pass it to new Crust(name, { version })

// [!code highlight]
const app = new Crust("my-cli", { version: "1.2.3" }).extend(stamp).action(() => {});
console.log((await run(app, [])).stdout); // => "version 1.2.3\n"
