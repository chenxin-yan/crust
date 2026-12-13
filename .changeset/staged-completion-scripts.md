---
"@crustjs/crust": patch
"@crustjs/core": patch
"@crustjs/completion": patch
---

Validated builds serve the completion scripts they already ship instead of regenerating them. Keep the `completions/` directory beside a standalone executable. Live value callbacks still run on demand. Upgrade Core alongside completion: the new `builtEntryName(context)` helper in `@crustjs/core/tooling` identifies the app whose build hooks ran. `__CRUST_ENTRY__` is reserved for the build.
