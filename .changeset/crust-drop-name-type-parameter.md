---
"@crustjs/core": minor
---

`Crust` drops its unused `Name` type parameter, so it has nine type parameters instead of ten. Breaking only for code that writes all of `Crust`'s type arguments: remove the `string` (or name literal) argument before the last one. `new Crust("name")` and code that names fewer type arguments are unchanged.
