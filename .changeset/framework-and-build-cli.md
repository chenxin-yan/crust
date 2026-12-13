---
"crustjs": minor
"@crustjs/cli": minor
"create-crust": minor
"@crustjs/effect": minor
"@crustjs/mcp": minor
---

**Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same. See the [migration guide](https://crustjs.com/docs/migration) for the complete import map and new prompt testing entry.
