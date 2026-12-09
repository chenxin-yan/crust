---
"@crustjs/crust": patch
---

The npm launcher of a binary CLI starts only the platform package of its own name and version: it reads each candidate's `package.json` and skips one that another version of the CLI installed. Besides the CLI's own `node_modules` and the folder beside it, it looks in each `node_modules` above, where npm puts the platform package when another version of the CLI holds the top-level place. It used to start the first binary it found, which could be another version's, and missed one hoisted higher. When none matches, "Missing platform package" names the `name@version` it needs. Rebuild to get the new launcher.
