---
"@crustjs/crust": minor
---

A Bun runtime package built with `crust.lazy` (the default) now writes the code it reaches only through `import()`, and its command modules loaded on use, as `bin/_chunk-*.js` files when that code totals 64 KiB or more, such as the SDK the `mcp()` Extension loads, so other commands no longer load it at start-up. Below that size the bundle is one file, as before. In a module loaded through `import()`, `import.meta.url` and `import.meta.path` now name its chunk file.
