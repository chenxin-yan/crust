import { run, defineCommand, defineContext } from "../../src/index.ts";
import { withEnv } from "../../src/testing/capture.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { runInteractive } from "../../src/testing/interactive.ts";
import type { Equal } from "../support/helpers.ts";

async function _typecheckWithEnvKeepsTypedRun() {
	const app = defineCommand("acme").add(
		defineCommand("deploy")
			.args({ name: "target", type: "string", required: true })
			.flags({ org: { type: "string", env: "ACME_ORG" } })
			.action(({ args, flags }) => ({ target: args.target, org: flags.org })),
	);
	const direct = () => run(app, ["deploy"], { args: { target: "prod" } });
	const outcome = await withEnv({ ACME_ORG: "test", UNSET: undefined }, direct);
	const same: Equal<typeof outcome, Awaited<ReturnType<typeof direct>>> = true;
	// @ts-expect-error -- a wrong command path is still a compile error inside withEnv
	await withEnv({}, () => run(app, ["deploi"], { args: { target: "prod" } }));
	// @ts-expect-error -- a wrong input type is still a compile error inside withEnv
	await withEnv({}, () => run(app, ["deploy"], { args: { target: 1 } }));
	// @ts-expect-error -- a variable's value is text
	await withEnv({ PORT: 8080 }, direct);
	return same;
}

// `provide` takes any Context instance: one the root provides, or one a command provides itself.
async function _typecheckProvideTakesAnyContext() {
	const clock = defineContext("clock").setup(() => "real");
	const local = defineContext("local").setup(() => 1);
	const app = defineCommand("cli")
		.provide(clock())
		.add(
			defineCommand("work")
				.provide(local())
				.use(local)
				.action(async ({ ctx }) => (await ctx.local) + 1),
		);
	await captureExecute(app, [], { provide: [clock.of("fake")] });
	runInteractive(app, [], { provide: [clock.of("fake")] });
	await captureExecute(app, ["work"], { provide: [local.of(2)] });
	runInteractive(app, ["work"], { provide: [local.of(2)] });
	// @ts-expect-error -- only a Context instance replaces one
	await captureExecute(app, [], { provide: [{ name: "clock" }] });
	// @ts-expect-error -- only a Context instance replaces one
	runInteractive(app, [], { provide: ["clock"] });
}
