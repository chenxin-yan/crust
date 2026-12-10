---
"@crustjs/core": patch
---

Type-checking `.args()` with several plain arguments costs less: a call whose arguments have literal names, no `variadic`, `schema` or `parse`, and no required argument after an optional one now skips the per-argument checks, as a call with one such argument already did. The benchmark's three-command CLI needs 4% fewer type instantiations (10,809 to 10,427).
