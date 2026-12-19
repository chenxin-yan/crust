import { defineCommand } from "../index.ts";
import type { AnyCommandDefinition } from "../index.ts";
import { nextSteps } from "./next-steps.ts";

const status = defineCommand("status", (cmd) =>
	cmd
		.args({ name: "env", type: "string", required: true })
		.flags({ watch: { type: "boolean" } })
		.action(() => {}),
);

function _nextStepsTypesInputFromTheDefinition() {
	defineCommand("deploy", (cmd) =>
		cmd.use(nextSteps).action(async ({ ctx }) => {
			const next = await ctx.nextSteps;
			next.add(status);
			next.add(status, { args: { env: "prod" }, flags: { watch: true } }, "Watch it");
			// @ts-expect-error `env` is required once `args` is given.
			next.add(status, { args: {} });
			// @ts-expect-error `env` is a string.
			next.add(status, { args: { env: 1 } });
			// @ts-expect-error `status` has no `--verbose` flag.
			next.add(status, { args: { env: "prod" }, flags: { verbose: true } });

			// @ts-expect-error Supplying input requires args.env, even with a valid flag.
			next.add(status, { flags: { watch: true } });

			// An erased definition has no shape to check input against, so it takes none.
			const erased: AnyCommandDefinition = status;
			next.add(erased);
			next.add(erased, undefined, "Check the status");
			// @ts-expect-error no input without a shape to check it against.
			next.add(erased, { flags: { bogus: true } });
			// @ts-expect-error not even input the original definition takes.
			next.add(erased, { args: { env: "prod" } });

			const bare = defineCommand("bare", (c) => c.action(() => {}));
			next.add(bare);
			next.add(bare, {});
			next.add(bare, undefined, "Run it");
			// @ts-expect-error words after `--` are arguments; there is no `raw` input.
			next.add(bare, { raw: ["--dry-run"] });
			const raw = { raw: ["--dry-run"] };
			// @ts-expect-error no `raw` input, held in a variable.
			next.add(bare, raw);
			// @ts-expect-error a primitive is no input.
			next.add(bare, 42);
			next.add("pnpm install");
			next.add("pnpm install", "Install dependencies");
			// @ts-expect-error A text step has no input to render.
			next.add("pnpm install", { args: {} });
		}),
	);
}

function _nextStepsOnErrorTakesDefinitions() {
	nextSteps({ onError: () => [{ command: status, input: { args: { env: "prod" } } }] });
	nextSteps({ onError: () => [{ command: "pnpm install", description: "Install dependencies" }] });
	// @ts-expect-error steps name a command by its definition, not a path.
	nextSteps({ onError: () => [{ command: ["status"] }] });
	// @ts-expect-error A text step has no input to render.
	nextSteps({ onError: () => [{ command: "pnpm install", input: { args: {} } }] });
}
