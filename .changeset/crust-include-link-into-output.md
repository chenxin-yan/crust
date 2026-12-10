---
"@crustjs/crust": patch
---

`crust build` now rejects a `crust.include` directory that reaches `.crust/` or the stage in `.crust.lock/` through a symlink. Such a link used to copy the previous build into the new root and every platform package, growing the release on each rebuild.
