---
"@crustjs/crust": minor
---

`crust build` now marks the code it bundles by defining `__CRUST_BUILT__` as `true`, instead of `process.env.CRUST_INTERNAL_BUILD` as `"1"`. If you bundle a Crust CLI with a bundler of your own, define `__CRUST_BUILT__` as `true` to leave the definition checks and build hooks out of it.
