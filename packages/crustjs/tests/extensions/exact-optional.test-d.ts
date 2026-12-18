import { confirm, input, multiselect, password, select } from "@crustjs/prompts";

import { help } from "../../src/extensions/help.ts";
import { nextSteps } from "../../src/extensions/next-steps.ts";
// Compiled with `exactOptionalPropertyTypes` (on in the shared tsconfig), as a consumer would:
// optional inputs commonly filled from optional flags accept an explicit `undefined`.
import { run, at, Crust, defineCommand } from "../../src/index.ts";

declare const fromFlag: string | undefined;
declare const maybeCount: number | undefined;
declare const maybeYes: boolean | undefined;

async function _promptsAcceptUndefined() {
	const _name: string = await input({
		message: "Name?",
		initial: fromFlag,
		default: fromFlag,
		placeholder: fromFlag,
		validate: (value) => void value.trim(),
	});
	const _secret: string = await password({ message: "Secret?", initial: fromFlag, mask: fromFlag });
	const _yes: boolean = await confirm({
		message: "Continue?",
		initial: maybeYes,
		default: maybeYes,
	});
	const _pick: "a" | "b" = await select({
		message: "Pick",
		choices: ["a", "b"],
		initial: fromFlag === "a" ? "a" : undefined,
		maxVisible: maybeCount,
	});
	await select({ message: "Pick", choices: [{ label: "One", value: 1, hint: fromFlag }] });
	const _many: Array<"a" | "b"> = await multiselect({
		message: "Pick",
		choices: ["a", "b"],
		initial: fromFlag === "a" ? ["a"] : undefined,
		min: maybeCount,
		max: maybeCount,
		required: maybeYes,
	});
	await confirm({ message: "Go?", theme: undefined });
}

async function _runInputAcceptsUndefined() {
	const add = defineCommand("add", (c) =>
		c
			.args({ name: "title", type: "string" })
			.flags({ count: { type: "number" } })
			.action(() => {}),
	);
	const app = new Crust("app").extend(nextSteps()).add(add);
	await run(app, ["add"], { args: { title: fromFlag }, flags: { count: maybeCount } });
	await run(app, ["add"], { args: undefined, flags: undefined });
	await at(app, ["add"]).run({ args: { title: fromFlag } });

	defineCommand("next", (c) =>
		c.use(nextSteps).action(async ({ ctx }) => {
			(await ctx.nextSteps).add(add, { args: { title: fromFlag } }, fromFlag);
		}),
	);
	nextSteps({ onError: () => [{ command: add, input: undefined, description: fromFlag }] });
	help({ onUnknownCommand: undefined });
}
