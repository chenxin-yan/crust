---
"@crustjs/core": patch
---

Type-checking an app costs fewer type instantiations: 105,518 instead of 158,042 for 100 commands that each take one argument and three flags (TypeScript 7), and 12.4% fewer on this repository's own 100-command fixture, which uses Contexts and schemas throughout.

A definition that no compile-time check can reject now skips those checks: a `.flags()` record with literal keys and no `parse`, `schema`, `requires`, or exclusive group, and no `choices` beside a `default`; a first `.args()` positional with no `schema` or `parse`, and no `choices` beside a `default`; and an `.add()` or inline `.command()` whose definitions use no Context. Any other definition is checked as before, so the same compile-time errors are reported.

The values of plain arguments and flags are inferred from `type`, `required`, and `default` alone, and typed `run()` and `at()` find their path by walking the command tree instead of listing every path of the application.
