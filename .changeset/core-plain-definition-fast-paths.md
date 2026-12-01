---
"@crustjs/core": patch
---

Type-checking an app costs fewer type instantiations: 113,252 instead of 158,042 for 100 commands that each take one argument and three flags (TypeScript 7), and 4.7% fewer on this repository's own 100-command fixture, which uses Contexts and schemas throughout.

A definition that no compile-time check can reject now skips those checks: a `.flags()` record with literal keys and no `choices`, `parse`, `schema`, `requires`, or exclusive group; a first `.args()` positional with no `variadic`, `schema`, `parse`, or `choices`; and an `.add()` or inline `.command()` whose definitions use no Context. Any other definition is checked as before, so the same compile-time errors are reported.
