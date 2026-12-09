---
"@crustjs/crust": patch
---

`@crustjs/crust` is about 34 kB smaller (7 kB gzip): `crust build` checks `engines` ranges and compiler versions with `verkit` instead of `semver`.
