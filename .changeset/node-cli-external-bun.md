---
"@crustjs/cli": minor
---

**Breaking:** `@crustjs/cli` now ships as a single Node.js 24+ package instead of installing a platform binary with an embedded Bun compiler. Install Bun 1.4+ on `PATH` on developer machines and CI runners that call `crust build` or `build()`, including for Node.js targets. AOT and trimming require Bun 1.5+.

The CLI no longer preloads `.env`. Export registry settings before publishing and use `crust publish --dry-run` to preview. Pass `--env-file .env` explicitly if you rely on it alongside other build env files.

`crust combine` and `crust publish` do not require Bun. This change does not affect the runtime requirements of the applications you build.
