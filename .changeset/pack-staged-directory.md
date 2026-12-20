---
"@crustjs/cli": patch
---

Omit `publishConfig.directory` and `publishConfig.linkDirectory` from staged manifests so pnpm can pack a CLI from `.crust/root` without looking for a second directory inside it.
