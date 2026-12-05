---
"@crustjs/extensions": patch
---

`updateNotifier()` recognizes the package manager from an executable path with an extension, such as `bun.exe`, `pnpm.cmd`, `pnpm.cjs` or `yarn.js`, when `npm_config_user_agent` is unset. These used to fall back to npm.
