import { defineCommand, defineContext, defineExtension } from "crustjs";

//#region use-site
const confirm = defineContext("confirm")
	.flags({ yes: { type: "boolean", description: "Skip the confirmation" } })
	.setup(({ flags }) => ({ skip: flags.yes === true }));

const confirmation = defineExtension("acme:confirmation").provide(confirm());

const remove = defineCommand("remove")
	.use(confirm) // [!code highlight]
	.action(async ({ ctx, stdout }) => {
		stdout((await ctx.confirm).skip ? "removed" : "pass --yes to remove");
	});
export const list = defineCommand("list").action(({ stdout }) => stdout("a b"));

export const app = defineCommand("my-cli").extend(confirmation).add(remove, list);
//#endregion

//#region hooks
export const audited = confirmation
	.use(confirm) // [!code highlight]
	.postRun(async ({ ctx, stderr }, outcome) => {
		// A handled invocation, such as --help, skipped flag validation.
		if (outcome.status !== "completed") {
			return;
		}
		if ((await ctx.confirm).skip) {
			stderr("confirmation skipped with --yes");
		}
	});
//#endregion
