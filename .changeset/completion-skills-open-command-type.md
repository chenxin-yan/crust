---
"@crustjs/completion": minor
"@crustjs/skills": minor
---

**Breaking (types):** `completion()` and `skills()` called with a `command` typed as `string` return an `Extension` whose contributed commands are `ReadonlyArray<AnyCommandDefinition>` instead of `ReadonlyArray<CommandDefinition<any, any, any, any>>`. Their elements have a `string` name and no `.as()`. The command tree stays open as before, and a literal `command` name, or none, is unaffected.
