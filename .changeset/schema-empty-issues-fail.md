---
"@crustjs/core": minor
"@crustjs/utils": minor
"@crustjs/prompts": minor
"@crustjs/store": patch
"@crustjs/env": patch
---

**Breaking:** a Standard Schema result of `{ issues: [] }` is a failure everywhere, as the Standard Schema specification defines it: only an absent or `undefined` `issues` is success. A schema that returns an empty `issues` list on success must return `{ value }` instead.

- **`@crustjs/core`:** an argument or flag whose schema returns it fails with `VALIDATION` at `flags.<name>` (or `args.<name>`), and the action does not run. Before, the raw value reached the action. `bindText(..., { validate: true })` now refuses it too, and `parseValue()` and an `.output()` schema report it as one line, `Validation failed`.
- **`@crustjs/utils`:** `normalizeStandardIssues([], prefix)` returns one issue, `{ message: "Validation failed", path }` at the prefix, instead of none.
- **`@crustjs/prompts`:** a prompt whose `schema` returns it rejects the input with `Validation failed`. Before, the input was accepted.
- **`@crustjs/store`:** a field whose schema returns it fails with the message `Validation failed` instead of an empty one.
- **`@crustjs/env`:** a variable whose schema returns it is rejected. Before, its text was returned unvalidated.
