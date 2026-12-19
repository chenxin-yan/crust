---
"@crustjs/cli": minor
---

**Breaking:** `@crustjs/cli` now ships as a single Node.js 24+ package instead of installing a platform binary with an embedded Bun compiler. Install Bun 1.4+ on `PATH` on developer machines and CI runners that call `crust build` or `build()`, including for Node.js targets. AOT and trimming require Bun 1.5+.

`crust combine` and `crust publish` do not require Bun. This change does not affect the runtime requirements of the applications you build.
