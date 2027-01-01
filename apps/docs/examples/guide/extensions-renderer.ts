import { run, defineCommand, defineExtension } from "crustjs";

export const quiet = defineExtension("acme:quiet", { scope: "root" })
	.globalFlags({ quiet: { type: "boolean" } })
	// [!code highlight:4]
	.renderer((ctx) =>
		// Drop what the action writes to stdout; keep its diagnostics.
		ctx.flags.quiet === true ? { text: () => {}, diag: ctx.stderr.write } : undefined,
	);

const app = defineCommand("app")
	.extend(quiet)
	.action(({ stdout }) => {
		stdout("deployed");
	});
console.log((await run(app, [])).stdout); // => "deployed\n"
console.log((await run(app, [], { flags: { quiet: true } })).stdout); // => ""
