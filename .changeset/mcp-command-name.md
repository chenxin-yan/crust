---
"@crustjs/mcp": minor
---

Rename the MCP server with `mcp({ commandName: "serve-mcp" })`. The `config` subcommand moves with it and uses the new name in generated launches. Explicit `launch` arguments are unchanged.

**Type change:** Options annotated as `McpExtensionOptions` can now include a dynamic command name, so `run()` no longer checks command paths for that app. Pass options inline or use `as const satisfies McpExtensionOptions` to preserve a literal or omitted name.
