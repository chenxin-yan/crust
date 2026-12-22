---
"crustjs": minor
"@crustjs/mcp": minor
---

Attach Extensions to a reusable command with `.extend()`. Their handlers and hooks run only on paths through that command. Use `ctx.scope` to locate the attachment, including after `.as()`. Local flags apply at the attachment and global flags throughout its subtree. Build hooks receive the whole snapshot and the current scope.

Keep host behavior such as help, version, rendering, completion and MCP on the entry command. Use `defineExtension(id, { scope: "root" })` for Extensions that require the application root. Extensions with required root metadata must pass this option. TypeScript rejects known root-only Extensions on children at `.add()`. Use `ChildCommandDefinition` to keep this check in generic helpers.
