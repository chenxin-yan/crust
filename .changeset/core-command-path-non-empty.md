---
"@crustjs/core": minor
---

A command path is typed as never empty: `ExtensionContext.commandPath`, the result of `ctx.commandPathOf()`, and `ParsedCommandArgv.path` are `readonly [string, ...Array<string>]` instead of `ReadonlyArray<string>`, so the root's name reads as `ctx.commandPath[0]` without a non-null assertion under `noUncheckedIndexedAccess`. **Breaking (types only):** code that builds one of these values itself, such as a test double of an `ExtensionContext`, must give at least the root's name.
