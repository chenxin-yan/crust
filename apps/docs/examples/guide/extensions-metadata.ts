import { run, defineCommand, defineExtension } from "crustjs";

const id = "acme:stamp";
// [!code highlight]
export const stamp = defineExtension<"version", typeof id>(id, { scope: "root" }).preRun((ctx) => {
	ctx.stdout(`version ${ctx.rootCommand.meta.version}`);
	//                                         ^?
});

// defineCommand("my-cli").extend(stamp);
// Type error (FIX_ROOT_META): Extension requires root metadata "version"; pass it to defineCommand(name, { version })

// [!code highlight:2]
const app = defineCommand("my-cli", { version: "1.2.3" })
	.extend(stamp)
	.action(() => {});
console.log((await run(app, [])).stdout); // => "version 1.2.3\n"
