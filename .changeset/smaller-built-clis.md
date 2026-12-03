---
"@crustjs/core": patch
"@crustjs/man": patch
"@crustjs/mcp": patch
"@crustjs/skills": patch
---

A built CLI carries less code it does not use.

- A program that defines no Context is bundled without the Context resolver, about 1 KB gzip. `defineContext()` is what makes the resolver available, so a bundler drops it when nothing calls that function. There is nothing to configure, and a CLI that uses Contexts is unchanged.
- Core no longer makes a Node runtime package carry Bun's helper for `await using`.
- Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
