# Resolve settings at the right boundary

Decide who may supply the value. A repository can be untrusted, and an environment variable is not necessarily an option the CLI should accept on argv.

- **One flag with a fallback:** set `env: "ACME_REGION"` on the flag. Explicit input wins; invalid environment values fail rather than falling through to a default. Keep secrets off argv, including examples and next-step suggestions.
- **Environment-only dependencies:** use `defineEnv("env", definitions)` from `crustjs/env`, `.provide(env())`, `.use(env)`, and `await ctx.env`. Keys are literal variable names. Validation runs on first access, so group variables by what must be available together. A command that only needs a local file shouldn't fail because a deployment credential is missing.
- **User preferences or project defaults:** use `defineConfig` from `crustjs/config`. Attach `configFlags(config)` on the root or a subcommand for file-backed flags and a help section. Separately attach `configCommand(config)` where users need `config get`, `set`, `unset` and `list`. Direct `get()`, `list()` and `set()` need neither Extension. Put executable names and other settings a checkout must not choose under `user`. Use `project` for repository facts and `both` only where a checkout may override a preference.
- **Private runtime state, counters or cache:** use a separate store from `@crustjs/store`. For OAuth credentials prefer `@crustjs/auth` over an ordinary settings file.

## Bind a setting once

```ts
import { defineCommand } from "crustjs";
import { configFlags, defineConfig } from "crustjs/config";

const config = defineConfig({
	name: "acme",
	both: { region: { type: "string", choices: ["us", "eu"], default: "us" } },
});

const deploy = defineCommand("deploy")
	.flags({ region: config.flag("region") })
	.action(({ flags, stdout }) => stdout(flags.region));

export const app = defineCommand("acme").extend(configFlags(config)).add(deploy);
```

Read `flags.region` once. It resolves explicit input, configured environment, nearest eligible project file, user file, then default. `config.get("region")` misses the explicit command value. Persist only on request with `config.set` (user file unless `{ project: true }`).

Test from a nested fixture directory with an isolated user config directory. Set different values at competing levels, omit the winner and check the next one takes over. Check that a user-only setting cannot be supplied by the checkout.
