# Provide shared services

Use an ordinary import for a pure helper. Use `defineContext` from `crustjs` when commands share a dependency that needs per-invocation setup, resources or test replacement. Put setup in the factory, not in command declarations or `.defer()` callbacks.

```ts
import { defineCommand, defineContext, defineFlag } from "crustjs";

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

// `.use()` declares the Contexts this command needs.
const deploy = defineCommand("deploy", { description: "Deploy an application" })
	.use(logging, auth)
	.args({ name: "target", type: "string", required: true })
	.action(async ({ args, ctx, stdout }) => {
		(await ctx.logging).debug(`deploying ${args.target}`);
		stdout(`${(await ctx.auth).user} deployed ${args.target}`);
	});

import { help, version } from "crustjs/extensions";

const app = defineCommand("my-cli", { description: "Deploy tool", version: "1.2.3" })
	.provide(logging(), auth())
	.add(
		deploy,
		deploy.as("ship"),
		defineCommand("status").action(({ stdout }) => stdout("ok")),
	)
	.extend(version(), help());

export { app };
```

## Trace the dependency path

- Supply instances with `.provide(logging(), auth())` on the command or an ancestor. Declare reads with `.use(logging, auth)` before the action, even on the root. For a setup dependency, chain `.use(other)` before `.setup()` and provide both.
- Context flags follow consumers, including transitive dependencies. Here `deploy` and `ship` accept `--verbose`; `status` doesn't. An Extension that declares `.use(logging)` for its hooks installs those flags across its subtree. Bind a structured logger to setup's `stderr` to keep diagnostics in invocation capture.
- Read `await ctx.auth` only where needed. Even destructuring starts setup. Reads share one value per invocation. Pass `signal` to cancellable work. Register `defer` immediately after acquisition or return a disposable, not both: cleanup runs once, in reverse order after post-run hooks, even on failure.

In [tests](testing.md), replace setup with `provide: [auth.of({ user: "Test" })]`. A disposable double is still disposed when read. Check both a skipped setup and a failure after acquisition.
