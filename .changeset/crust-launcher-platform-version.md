---
"@crustjs/crust": patch
---

The npm launcher of a binary CLI now starts only the platform package of its own name and version: it reads each candidate's `package.json` and skips one that another version of the CLI installed, nested, hoisted or above, and keeps looking. When none matches, "Missing platform package" names the `name@version` it needs. It used to start the first binary it found, which could be another version's. Rebuild to get the new launcher.
