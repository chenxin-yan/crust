---
"crustjs": minor
"@crustjs/mcp": minor
---

**Breaking:** With `strictNullChecks` enabled, TypeScript now reports known missing Extension owners when you pass a command tree to `execute()`, `run()`, `at()` or `snapshot()`. With it disabled, Crust checks ownership during preparation. An import makes a custom definition key visible across the project, but only an Extension on the command or an ancestor can own it. For example, install `prompts()` above a command that sets `prompt` on a flag, or `mcp()` on the root for `mcp` metadata. You can still define reusable commands before installing the owner.

If you explicitly annotate an Extension that calls `.owns()`, preserve its inferred return type or pass the claimed keys as the final `Owned` type argument. For example, use `"flags:hint"` for `.owns({ flags: { hint: true } })`.
