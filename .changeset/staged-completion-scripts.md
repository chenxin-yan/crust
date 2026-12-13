---
"@crustjs/crust": patch
"@crustjs/core": patch
"@crustjs/completion": patch
---

Validated Bun runtime packages without bundler plugins reuse the completion scripts they already ship. Keep the app selected at build time stable at launch. Missing scripts and other targets render live. Live value callbacks still run on demand. Upgrade Core alongside completion: the new `builtEntryName(context)` helper in `@crustjs/core/tooling` identifies the app whose build hooks ran. `__CRUST_ENTRY__` is reserved for the build.
