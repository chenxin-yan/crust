---
"@crustjs/core": patch
---

Type-checking a CLI built with `.flags()`, `.args()`, `.add()` and `.command()` costs TypeScript about 2% fewer type instantiations: `.add()` only works out which Contexts are available when an added command declares one, and plain flag records and command names are checked with fewer helper types.
