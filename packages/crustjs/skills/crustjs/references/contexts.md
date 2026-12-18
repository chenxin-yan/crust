# Provide shared services

Use an ordinary import for a pure helper. Use `defineContext` from `crustjs` when commands share a dependency that needs per-invocation setup, resources or test replacement. Put setup in the factory, not the definition recipe.

```ts
import { run, at, Crust, defineCommand, defineContext, defineFlag } from "crustjs";

const verbose = defineFlag({ type: "boolean" });
const logging = defineContext("logging")
	.flags({ verbose })
	.setup(({ flags, stderr }) => ({
		debug(message: string) {
			if (flags.verbose) {
				stderr(message);
			}
		},
	}));
const auth = defineContext("auth").setup(() => ({ user: "Ada" }));

// Inert until added; `.use()` declares the Contexts this command needs.
const deploy = defineCommand("deploy", { description: "Deploy an application" }, (command) =>
	command
		.use(logging, auth)
		.args({ name: "target", type: "string", required: true })
		.action(async ({ args, ctx, stdout }) => {
			(await ctx.logging).debug(`deploying ${args.target}`);
			stdout(`${(await ctx.auth).user} deployed ${args.target}`);
		}),
);

import { help, version } from "crustjs/extensions";

const app = new Crust("my-cli", { description: "Deploy tool", version: "1.2.3" })
	.provide(logging(), auth()) // providers must precede the definitions that use them
	.add(deploy, deploy.as("ship"))
	.command("status", (command) => command.action(({ stdout }) => stdout("ok")))
	.extend(version(), help());

const outcome = await run(app, ["deploy"], { args: { target: "prod" }, flags: { verbose: true } });
if (outcome.status === "failed") {
	throw outcome.error;
}
if (outcome.status === "completed") {
	console.log(outcome.stdout);
} // => Ada deployed prod

const ship = at(app, ["ship"]);
const shipped = await ship.run({ args: { target: "staging" } });
console.log(shipped.status); // => completed
```

## Trace the dependency path

1. `.use(logging, auth)` declares what a reusable command needs. `.provide(logging(), auth())` installs instances before adding it. Inline children added after a provider see it directly. For a Context that depends on another, declare `.use(other)` before `.setup` and provide both.
2. A Context's flags follow its users. A sibling reusable command that doesn't use `logging` won't accept its `--verbose`. For structured diagnostics, create a logger here with a sink bound to the `stderr` writer from setup; import `@crustjs/log` directly. The app chooses the verbosity policy.
3. Read `await ctx.auth` only on the path that needs it. Property access starts setup, even if you destructure without awaiting. Reads share the same setup in one invocation. Pass `signal` to cancellable work and register `defer` as soon as each resource is acquired. Deferred callbacks run in reverse order after post-run hooks, including on failure.

To test without real setup, pass `{ provide: [auth.of({ user: "Test" })] }` as the fourth argument to `run`. Verify the replacement affects only that invocation. A disposable double still gets disposed if read. Check a path that skips setup and one that fails after acquisition.
