---
"@crustjs/core": patch
---

Type-checking a CLI costs less: `Crust` now declares the variance of six of its type parameters, so TypeScript no longer works it out by comparing every member of the class on the first `.command()` or `defineCommand()`. A three-command CLI with `help()` and `version()` needs 24% fewer type instantiations (16,334 to 12,388). Which apps are assignable to which `Crust` types is unchanged.
