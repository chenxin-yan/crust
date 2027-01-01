---
name: crustjs
description: Use when building or testing a TypeScript CLI with crustjs, including commands, Contexts, Extensions, configuration, agent interfaces and packaging. For build CLI flags, use the crust skill or local help.
---

# Build a Crust CLI

Start with one invocation. Decide what the caller passes, what a script can read, and how failure looks. Check the project's installed exports and types: standalone packages and integrations version separately.

Keep command definitions importable. Tests, help and build tools need the tree without starting the CLI. Chain the returned builders and call `await execute(app)` from `crustjs` once in the executable entry.

Return data from `.action()` and format it in `.print()`. That gives typed callers and `--json` the same result without parsing human text. Use `stderr` for progress and [`report`](references/io.md) for structured advice.

```ts
import { defineCommand } from "crustjs";
import { help, json } from "crustjs/extensions";

const status = defineCommand("status")
	.args({ name: "service", type: "string", required: true })
	.flags({ verbose: { type: "boolean", short: "v" } })
	.action(({ args, flags, stderr }) => {
		if (flags.verbose) stderr("Reading local state");
		return { service: args.service, ready: true };
	})
	.print(({ service }) => `${service}: ready`);

export const app = defineCommand("fleet").extend(help(), json()).add(status);
```

Check `fleet status api -v --json`: stdout should parse as `{"service":"api","ready":true}`, with `Reading local state` only on stderr. Without `--json`, expect `api: ready`. Omit the service and expect a usage error before the action runs.

## Follow the task

- [Define commands and inputs](references/commands.md) for routing, wrapper arguments, schemas and typed options.
- [Separate data from presentation](references/io.md) for renderers, stdin, streaming, cancellation and exit codes.
- [Provide shared services](references/contexts.md) for lazy setup, shared flags, logging, cleanup and doubles.
- [Add behavior across commands](references/extensions.md) for prompts, confirmation, hooks and owned metadata.
- [Resolve settings](references/configuration.md) for environment, project and user files, or persisted state.
- [Expose an HTTP API](references/openapi.md) for generated commands, authentication and request policy.
- [Test the right boundary](references/testing.md) for typed calls, actual argv and terminal interaction.
- [Ship the app](references/distribution.md) for build metadata, assets, completion, man pages, skills and snapshot tooling.

Type-check and exercise success and failure. After changing definitions, inspect `await snapshot(app)` or run a validating build: one invocation won't visit every branch.
