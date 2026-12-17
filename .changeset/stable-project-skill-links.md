---
"crustjs": patch
---

Project skill links now follow upgrades through `node_modules` when the dependency resolves to the running CLI's own package and skills. Run `skills repair --scope project` to migrate working links out of versioned stores and point agent links through the shared folder. Automatic repair still leaves working links alone.
