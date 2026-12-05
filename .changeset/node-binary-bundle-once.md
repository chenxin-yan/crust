---
"@crustjs/crust": patch
---

`crust build` for Node.js binaries bundles each command with Bun once and reuses that bundle for every target, instead of bundling it again per target. The executables are unchanged.
