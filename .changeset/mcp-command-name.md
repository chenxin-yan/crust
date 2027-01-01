---
"@crustjs/mcp": patch
---

Rename the MCP server with `mcp({ commandName: "serve-mcp" })`. The `config` subcommand moves with it and uses the new name in generated launches. Explicit `launch` arguments are unchanged.
