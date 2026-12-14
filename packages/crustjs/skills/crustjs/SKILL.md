---
name: crustjs
description: Author, test, package or explicitly migrate a Crust CLI (crustjs or legacy @crustjs/core). Use for typed commands, Contexts, Extensions, output, configuration and generated commands. For build tool flags, use the separate crust operating skill or the installed command's help.
---

# Work on the application, not the build tool

Check the target workspace's manifest, resolved packages, public exports and declarations before choosing imports. These examples target `crustjs` 0.9. Standalone libraries and integrations version separately. If the app uses `@crustjs/core`, keep its current imports and behavior for ordinary edits. Only for a requested upgrade, follow [Migrate a pre-0.9 app](references/migration.md).

## Start with the command contract

Pick one concrete invocation. Identify its input, return value, human output, diagnostics and failure status. Extend the existing app, retaining the builder each call returns. Keep the exported app importable without running it. In the executable entry, call `await app.execute()` once.

```ts
import { Crust, rendersResult } from "crustjs";
import { help, json } from "crustjs/extensions";

export const app = new Crust("fleet").extend(help(), json()).command("status", (command) =>
	command
		.args({ name: "service", type: "string", required: true })
		.flags({ verbose: { type: "boolean", short: "v" } })
		.action(({ args, flags, stdout, stderr }) => {
			if (flags.verbose) stderr("Reading local state");
			const result = { service: args.service, ready: true };
			if (!rendersResult(stdout)) stdout(result.service + ": ready");
			return result;
		}),
);
```

For `fleet status api -v --json`, parse stdout as one object, not a quoted JSON string. Only stderr should say `Reading local state`. Without `--json` expect `api: ready`. With no service, expect a usage error and no action diagnostic.

## Follow the task

- [Define commands and inputs](references/commands.md) for routing, wrapper arguments, schemas and typed options.
- [Separate data from presentation](references/io.md) for renderers, stdin, streaming, cancellation and exit codes.
- [Provide shared services](references/contexts.md) for lazy setup, shared flags, logging, cleanup and doubles.
- [Add behavior across commands](references/extensions.md) for prompts, confirmation, hooks and owned metadata.
- [Resolve settings](references/configuration.md) for environment, project and user files, or persisted state.
- [Expose an HTTP API](references/openapi.md) for generated commands, authentication and request policy.
- [Test the right boundary](references/testing.md) for typed calls, actual argv and terminal interaction.
- [Ship the app](references/distribution.md) for build metadata, assets, completion, man pages, skills and snapshot tooling.

Type-check the changed path and exercise the invocation and its failure case. When changing definitions, inspect the assembled tree or run the project's validating build: a single successful command doesn't visit every branch.
