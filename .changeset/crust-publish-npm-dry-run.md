---
"@crustjs/crust": patch
---

`crust publish` now refuses to publish while npm's own `dry-run` setting is on (`npm_config_dry_run=true`, or `dry-run=true` in an `.npmrc`). It reads the setting with `npm config get dry-run` before the first upload, once for the staged package directories it will upload and again in each of them that has its own `.npmrc`, and stops with "Nothing was published"; under that setting `npm publish` uploads nothing and exits 0, and `crust publish` used to report the packages as published. Unset the setting to publish, or run `crust publish --dry-run` to preview, which stays offline as before.
