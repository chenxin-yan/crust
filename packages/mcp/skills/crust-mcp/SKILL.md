---
name: crust-mcp
description: Use when exposing Crust commands as MCP tools with @crustjs/mcp or checking tool visibility, schemas, results and stdio framing.
---

# Review the tool surface before serving

Build tools from the assembled app, not a second schema registry. Review what a client can invoke before starting the server.

```ts
import { mcp } from "@crustjs/mcp";
import { defineCommand } from "crustjs";

const deploy = defineCommand("deploy", { description: "Deploy the app" })
	.args({ name: "target", type: "string", required: true, choices: ["staging", "prod"] })
	.flags({ "dry-run": { type: "boolean" } })
	.action(({ args, flags }) => ({ target: args.target, dryRun: flags["dry-run"] === true }));

// `mcp` serves the tree it runs in, so commands added after `.extend(mcp())` are tools too.
export const app = defineCommand("my-cli", { description: "Manage deployments", version: "1.2.3" })
	.extend(mcp())
	.add(
		deploy,
		defineCommand("wipe", { description: "Delete everything", mcp: false }).action(() => {}),
	);
```

If `mcp` conflicts with an application command, use `mcp({ commandName: "serve-mcp" })`. Run `<cli> serve-mcp config` to generate the client launch. An explicit `launch` is used as supplied, so include the chosen name in its `args`. Keep the metadata key `mcp`.

## Decide what may run unattended

Import `snapshot` from `crustjs` and `toolsFromSnapshot` from `@crustjs/mcp`. Inspect `toolsFromSnapshot(await snapshot(app))`. Visible application actions become tools, including the root if it has an action. Check generated commands too. An `include` path can add Extension commands; it isn't an allowlist. Use canonical paths. Inspect for collisions such as `a b` and `a_b`.

Set `mcp: false` on interactive, unsafe or unsupported branches. It excludes descendants even with `include`. Install `mcp()` when using the metadata key, even if serving programmatically. `readOnlyHint` describes behavior, not permissions. Enforce authorization in the operation.

## Keep the protocol clean

- Use the contributed `mcp` command for a CLI or `serveStdio(app)` for a dedicated entry. Process stdout and stdin carry protocol frames. Use invocation writers, never direct stdout writes. Captured stderr reaches the client as text, so redact diagnostics. A tool's stdin is empty.
- Clients can supply `yes: true` to `confirmation()`. If a human must approve, require that separately or exclude the tool. Clients send a flat object of argument and flag names, not argv or nested `args` and `flags`. Omit Extension switches such as `--json`. Account for environment fallbacks in the server process.
- Return plain JSON data. Objects become structured content directly; arrays and primitives are wrapped under `result`. If a tool advertises an output schema, a text-only result is an error. Forward `signal` to cancellable work.

Assert the exact tool names and inputs from the snapshot, including absence of excluded branches. With a test transport on `createMcpServer(app)`, call a tool successfully and with invalid input. Check structured content, `isError` on failure and a clean protocol stream.
