import { defineCommand, defineExtension, execute } from "crustjs";

declare module "crustjs" {
	interface FlagExtras {
		/** Printed when the flag is left out. */
		hint?: string;
	}
}

const hints = defineExtension("acme:hints")
	.owns({ flags: { hint: true } })
	.preRun(({ command, input, stderr }) => {
		for (const [name, flag] of Object.entries(command.flags)) {
			if (flag.hint && input.sources.flags[name] === undefined) {
				stderr(`--${name}: ${flag.hint}`);
			}
		}
	});

const app = defineCommand("deploy")
	.extend(hints)
	.flags({ region: { type: "string", hint: "Pick the region closest to your users" } })
	.action(({ flags, stdout }) => stdout(`deploying to ${flags.region ?? "the default region"}`));

await execute(app);
