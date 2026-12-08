---
"@crustjs/core": minor
"@crustjs/utils": minor
"@crustjs/man": patch
"@crustjs/completion": patch
---

`@crustjs/core/tooling` no longer exports `isInstalledCommandName()`, `INSTALLED_COMMAND_NAME_RULE` or `formatDefault()`, and none of the three has a public replacement. Core never used the name rule: it checks the file and package names `crust build`, `create-crust`, shell completion and man pages write. The Crust packages now share it through `@crustjs/utils`, an internal package that `@crustjs/man` and `@crustjs/completion` gain as a dependency. The rule itself is unchanged and the `crust build` documentation states it: letters, digits, `.`, `_`, and `-`, starting with a letter or digit. `formatDefault()` had no caller outside Core; `formatDescription()` still writes a default into a description.
