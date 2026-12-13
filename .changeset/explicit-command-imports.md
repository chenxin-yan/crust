---
"@crustjs/crust": patch
---

`crust build` no longer rewrites statically imported command modules to load on first use. Their top-level code now runs at startup, as it does from source. Remove `crust.lazy` from `package.json` and move expensive action-only imports into the action with `await import()`. Command recipes still run on demand. The build tree shows snapshot sources instead of predicted load times.
