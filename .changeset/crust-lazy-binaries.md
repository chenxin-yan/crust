---
"@crustjs/crust": minor
---

Bun binaries now load code reached only through `import()` when a command first runs it instead of at startup: each `import()` is embedded as its own chunk, and `crust build` prints how many. This is on by default; set `"crust": { "lazy": false }` in `package.json` to build one inlined bundle as before. In a lazily imported module, `import.meta.url` and `import.meta.path` now name its chunk inside the binary.
