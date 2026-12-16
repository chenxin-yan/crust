---
"@crustjs/mcp": minor
---

**Breaking:** Each eligible command is now always listed and called by its own MCP tool name. Remove the `discovery` option from `mcp()`, `createMcpServer()` and `serveStdio()`. Clients handle discovery instead of using `search_tools`, `get_tool_details` and `call_tool`.

Use `McpToolsOptions` instead of `McpServerOptions`. `toolsFromSnapshot()` no longer returns `argNames` or `urlFields` on `McpTool`; use `commandInputFields(command)` from `crustjs/tooling` if you need them.
