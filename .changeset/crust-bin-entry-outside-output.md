---
"@crustjs/crust": patch
---

`crust build` now rejects a package.json `bin` entry inside `.crust/`, written there or reached through a symlink. A successful build used to delete such an entry along with the previous stage, so the next build had no source to build.
