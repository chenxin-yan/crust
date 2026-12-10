---
"@crustjs/crust": patch
---

`crust publish` now refuses a stage whose artifact kind differs from package.json `crust.artifact`, such as a runtime package staged with `--artifact package` for a project that ships binaries.
