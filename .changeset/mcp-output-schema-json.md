---
"@crustjs/mcp": minor
---

`McpToolOutputSchema` types its keywords as `JsonValue` instead of `unknown`, matching the `Readonly<JsonObject>` output schema of a Command Snapshot it is built from.
