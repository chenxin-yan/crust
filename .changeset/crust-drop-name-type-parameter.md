---
"@crustjs/core": minor
---

`Crust` drops its unused `Name` type parameter, so it has nine type parameters instead of ten. Breaking for code that writes the ninth type argument, `Name` (`string` or a name literal): remove it, and a tenth, `Caps`, becomes the ninth. `new Crust("name")` and code that writes at most eight type arguments are unchanged.
