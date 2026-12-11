---
"@crustjs/core": patch
---

Type-checking `.extend()` costs less when every Extension passed is one its checks cannot fail for: it provides no Context, adds no command, uses no Context in its hooks, and the root has the metadata it requires, as `help()` and `version()` do. The benchmark's three-command CLI needs 4% fewer type instantiations (12,388 to 11,864).
