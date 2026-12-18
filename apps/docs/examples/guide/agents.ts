//#region deploy
import { defineCommand } from "crustjs";
import { confirmation, nextSteps } from "crustjs/extensions";
import { z } from "zod";

const deploy = defineCommand("deploy", { description: "Deploy a release" }, (cmd) =>
	cmd
		.use(confirmation, nextSteps)
		.args({ name: "target", type: "string", required: true, choices: ["staging", "prod"] })
		.flags({
			release: { type: "string", default: "latest", description: "Release to deploy" },
			"dry-run": { type: "boolean", description: "Print what would be deployed" },
		})
		// [!code highlight]
		.result(z.object({ target: z.string(), release: z.string(), dryRun: z.boolean() }))
		.action(async ({ args, flags, ctx, stderr }) => {
			const { target } = args;
			const { release } = flags;
			// Preview before confirming, so a dry run never prompts.
			if (flags["dry-run"]) {
				return { target, release, dryRun: true };
			}
			if (target === "prod") {
				const ask = await ctx.confirm;
				await ask(`Deploy ${release} to prod?`);
			}
			// Progress stays on stderr in both text and JSON modes.
			stderr(`Deploying ${release} to ${target}`);
			const steps = await ctx.nextSteps;
			steps.add(status, { args: { target } }, "Watch the rollout");
			// [!code highlight]
			return { target, release, dryRun: false };
		})
		.print(({ dryRun, release, target }) =>
			dryRun ? `Would deploy ${release} to ${target}` : undefined,
		),
);
//#endregion

//#region status
const status = defineCommand("status", { description: "Watch a rollout" }, (cmd) =>
	cmd
		.args({ name: "target", type: "string", required: true })
		// [!code highlight]
		.action(async function* ({ args, stdout }) {
			for (const step of ["build", "ship"]) {
				stdout(`${step}: done`);
				// [!code highlight]
				yield { step };
			}
			return { target: args.target, healthy: true };
		}),
);
//#endregion

//#region prompts
import { input as prompt } from "@crustjs/prompts";

const init = defineCommand("init", { description: "Create a project" }, (cmd) =>
	cmd
		.flags({
			name: { type: "string", description: "Project name" },
			region: { type: "string", description: "Deployment region", default: "us-east-1" },
		})
		.action(async ({ flags, stdout }) => {
			// [!code highlight]
			const name = await prompt({ message: "Project name?", initial: flags.name, default: "demo" });
			stdout(`Created ${name} in ${flags.region}`);
		}),
);
//#endregion

//#region app
import { Crust, execute } from "crustjs";
// `confirmation` and `nextSteps` are imported with `deploy` above.
import { help, json, jsonInput, schema } from "crustjs/extensions";

export const app = new Crust("my-cli", { description: "Deploy releases" })
	.extend(help(), jsonInput(), json(), schema(), confirmation(), nextSteps())
	.add(deploy, status, init);
//#endregion

if (import.meta.main) {
	await execute(app);
}
