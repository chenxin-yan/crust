---
"crustjs": minor
"@crustjs/mcp": minor
---

**Breaking:** TypeScript now reports known missing Extension owners when you pass a command tree to `execute()`, `run()`, `at()` or `snapshot()`. An import makes a custom definition key visible across the project, but only an Extension on the command or an ancestor can own it. For example, install `prompts()` above a command that sets `prompt` on a flag, or `mcp()` on the root for `mcp` metadata. You can still define reusable commands before installing the owner.

Built CLIs no longer copy unused ownership lists when building Extensions.
