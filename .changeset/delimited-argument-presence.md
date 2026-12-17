---
"crustjs": minor
---

**Breaking:** An omitted optional `variadic: "afterDoubleDash"` argument without a default now gives `undefined` instead of `[]`. Use `args.extra ?? []` to treat both alike. Schemas also receive `undefined` on omission; accept it or supply a schema default if the argument is optional.

A bare `--` or an explicit `[]` in `run()` supplies an empty array with source `argv` or `run`, respectively. Defaults apply only on omission. Required tails without defaults still need at least one value. Ordinary variadics and `"passthrough"` are unchanged.
