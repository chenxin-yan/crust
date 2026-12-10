---
"@crustjs/crust": patch
---

The npm launcher of a binary CLI now finds a platform package that npm hoisted above the package that depends on the CLI, as happens when another version of the CLI holds the top-level place. It used to fail with "Missing platform package". Rebuild to get the new launcher.
