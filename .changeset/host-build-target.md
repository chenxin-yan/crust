---
"@crustjs/cli": minor
---

Use `crust build --target host` or `build({ targets: ["host"] })` to build a standalone executable for the current machine without changing the release platforms in `crust.targets`. If a stage is incomplete and `crust.aot` is enabled, `crust publish` now explains how to combine builds from matching hosts.
