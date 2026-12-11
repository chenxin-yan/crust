---
"@crustjs/core": patch
---

Type-checking an inline `.command()` costs less: the command's shape is read from the recipe builder's state once, instead of being assembled into a definition and taken apart again, twice. A CLI of 100 inline commands needs 20% fewer type instantiations (115,294 to 91,850); the benchmark's three-command CLI needs 9% fewer (11,864 to 10,828).
