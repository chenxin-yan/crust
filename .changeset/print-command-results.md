---
"crustjs": minor
"@crustjs/mcp": minor
---

**Breaking:** Replace `.output(schema)` with `.result(schema)` and `declareOutput<T>()` with `declareResult<T>()`. A result contract validates or describes data without controlling how it prints.

Replace `rendersResult(stdout)` checks with `.print()` after the action. For example, `.action(() => getUsers()).print((users) => table(users))` builds the table only when no Renderer handles the result. Return text from the printer, or write to its `stdout` directly. Returning data from an action alone still prints nothing.

Under `--json`, the JSON Renderer skips `.print()` and forwards explicit action and Context stdout writes to stderr immediately, even for commands with a result schema. Move human views into `.print()` to avoid duplicate output. Update `@crustjs/mcp` alongside `crustjs` for the new result contract.
