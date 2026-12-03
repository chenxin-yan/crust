---
"@crustjs/core": patch
"@crustjs/man": patch
"@crustjs/mcp": patch
"@crustjs/skills": patch
---

A built CLI carries less code it does not use.

- Core no longer makes a Node runtime package carry Bun's helper for `await using`.
- Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
