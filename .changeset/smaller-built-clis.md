---
"@crustjs/core": patch
"@crustjs/man": patch
"@crustjs/mcp": patch
"@crustjs/skills": patch
---

A built CLI carries less code it does not use.

- A program that defines no Context is bundled without the code that serves Contexts, about 2 KB gzip. Each Context carries that code with it, so a bundler drops it when nothing calls `defineContext()`. There is nothing to configure. A CLI that uses a Context is about 0.3 KB larger.
- A Context or Extension defined by another copy of `@crustjs/core`, such as a second installed version, is refused where it is handed to an app, with a `DEFINITION` error of reason `foreign-handle`. Before, it failed inside Core with a `TypeError`.
- A CLI that uses `man()` no longer carries the page renderer: `crust build` runs it, the built CLI never does. About 2.7 KB gzip.
- Bundled with esbuild and the build marker defined, a CLI no longer carries the snapshot protocol, about 1.2 KB gzip. Output from `crust build` is unchanged.
- Core no longer makes a Node runtime package carry Bun's helper for `await using`.
- Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
