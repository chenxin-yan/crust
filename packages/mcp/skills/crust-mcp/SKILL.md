---
name: crust-mcp
description: Expose Crust commands as MCP tools with @crustjs/mcp. Use to audit tool visibility, preserve stdio framing, choose discovery or test tool schemas and results.
---

# Review the tool surface before serving

Check `@crustjs/mcp` and its installed framework peer. These imports target `crustjs`; keep older projects on their installed imports unless migrating. Work from the finished application, not a second registry of tool schemas.

```ts
import { mcp } from "@crustjs/mcp";
import { Crust, defineCommand } from "crustjs";

const deploy = defineCommand("deploy", { description: "Deploy the app" }, (command) =>
	command
		.args({ name: "target", type: "string", required: true, choices: ["staging", "prod"] })
		.flags({ "dry-run": { type: "boolean" } })
		.action(({ args, flags }) => ({ target: args.target, dryRun: flags["dry-run"] === true })),
);

// `mcp` serves the tree it runs in, so commands added after `.extend(mcp())` are tools too.
export const app = new Crust("my-cli", { description: "Manage deployments", version: "1.2.3" })
	.extend(mcp())
	.add(deploy)
	.add(
		defineCommand("wipe", { description: "Delete everything", mcp: false }, (c) =>
			c.action(() => {}),
		),
	);
```

## Decide what may run unattended

Inspect `toolsFromSnapshot(await app.snapshot())` from `@crustjs/mcp`. Visible application actions become tools, including the root if it has an action. Check generated commands too. An `include` path can add Extension commands; it isn't an allowlist. Use canonical paths. Inspect for collisions such as `a b` and `a_b`.

Set `mcp: false` on interactive, unsafe or unsupported branches. It excludes descendants even with `include`. Install `mcp()` when using the metadata key, even if serving programmatically. Hints such as `readOnlyHint` describe behavior; enforce permissions inside the operation. For a very large tree use `mcp({ discovery: "progressive" })` to expose search, details and invocation instead of listing every schema. This changes discovery, not access.

## Keep the protocol clean

- Use the contributed `mcp` command for a CLI or `serveStdio(app)` for a dedicated entry. Process stdout and stdin carry protocol frames. Use invocation writers, never direct stdout writes. Captured stderr reaches the client as text, so redact diagnostics. A tool's stdin is empty.
- Clients send a flat object of argument and flag names, not argv or nested `args` and `flags`. Omit Extension switches such as `--json`. Account for environment fallbacks in the server process.
- Return plain JSON data. Objects become structured content directly; arrays and primitives are wrapped under `result`. If a tool advertises an output schema, a text-only result is an error. Forward `signal` to cancellable work.

Assert the exact tool names and inputs from the snapshot, including absence of excluded branches. With a test transport on `createMcpServer(app)`, call a tool successfully and with invalid input. Check structured content, `isError` on failure and a clean protocol stream.
