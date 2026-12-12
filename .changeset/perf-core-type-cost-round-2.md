---
"@crustjs/core": patch
---

Reduce TypeScript type-checking instantiations and allocated types for `Crust` command builders by flattening `FlagDef` into concrete interfaces and short-circuiting common `.args()`, `.flags()`, `.extend()`, `.action()`, `.output()`, and `.group()` type paths.
