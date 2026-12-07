---
"@crustjs/core": minor
"@crustjs/utils": minor
"@crustjs/man": patch
"@crustjs/completion": patch
---

`@crustjs/core/tooling` no longer exports `isInstalledCommandName()`, `INSTALLED_COMMAND_NAME_RULE` or `formatDefault()`. Core never used the name rule: it checks the file and package names `crust build`, `create-crust`, shell completion and man pages write, so it now lives in `@crustjs/utils/installed-command-name`, which `@crustjs/man` and `@crustjs/completion` depend on. The rule itself is unchanged, and the `crust build` documentation states it. `formatDefault()` had no caller outside Core; `formatDescription()` still writes a default into a description.
