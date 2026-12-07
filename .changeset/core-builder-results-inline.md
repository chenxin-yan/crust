---
"@crustjs/core": patch
---

Type-checking `.flags()`, `.args()`, `.add()` and `.command()` calls costs about 3% fewer type instantiations on a 100-command app (7% with inline `.command()` children). Editors now show the builder these calls return as `Crust<…>` with the flags, arguments and commands it holds, instead of `AfterFlags<…>`, `AfterArgs<…>` or `AfterAdd<…>` over the builder they were called on.
