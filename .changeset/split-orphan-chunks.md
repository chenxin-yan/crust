---
"@crustjs/crust": patch
---

A runtime package split by `crust.external` no longer stages `_chunk-*.js` files that nothing loads, which Bun emits for an `import()` whose caller was tree-shaken away.
