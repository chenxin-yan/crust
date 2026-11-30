---
"@crustjs/core": minor
---

A validated `CommandSection`'s `only` or `except` (on snapshot `meta.sections`) is typed `ReadonlyArray<string>` instead of a nonempty tuple. `CommandSectionInput` still requires a nonempty list, but an empty list from untyped input is kept as given, so the nonempty output type was not true. **Breaking (types only):** code that reads `section.only[0]` as a `string` must handle `undefined`.
