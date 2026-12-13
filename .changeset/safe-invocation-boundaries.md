---
"@crustjs/core": minor
"@crustjs/extensions": minor
"@crustjs/completion": patch
"@crustjs/crust": patch
"@crustjs/openapi": patch
"@crustjs/store": minor
"@crustjs/style": patch
"@crustjs/testing": minor
---

- Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
- With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
- Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
- Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
- `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
- Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
- Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.
