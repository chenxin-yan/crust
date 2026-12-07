---
"@crustjs/core": minor
---

`formatDescription()` from `@crustjs/core/tooling` now takes the documented command or flag (or an object with any of its `description`, `default`, `choices`, `env` and `deprecated`; for an argument, its `description`, `default` and `choices`) and an optional annotation formatter, instead of six positional values: `formatDescription(flag.description, flag.default, flag.choices, dim, flag.env, flag.deprecated)` becomes `formatDescription(flag, dim)`. New for renderers: `DocumentationFlag.repeatable`, `true` for a `multiple` or a `count` flag, which says a flag can be given more than once, `markdownFlagSpellings()` and `walkCommandDocumentation()`.
