---
"@crustjs/crust": patch
---

`crust publish` now holds the `.crust.lock` that `crust build` takes, from reading the stage to its last npm call, so a build cannot replace `.crust/` between two uploads, and a publish refuses to start while a build runs.
