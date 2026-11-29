---
"@crustjs/crust": patch
---

The npm launcher of a binary release starts the platform package in the root package's own `node_modules` before one hoisted beside it. npm nests a dependency when another version holds the hoisted place, so the launcher of one version could start the binary of another.
