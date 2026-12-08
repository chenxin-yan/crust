---
"@crustjs/core": patch
---

A flag's `requires` no longer counts a repeatable flag given as an empty list, such as `--tags ""` with a `delimiter`, as present, matching how `required` already treats it.
