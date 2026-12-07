---
"@crustjs/crust": patch
---

`crust --help`, `crust --version` and other commands that do not build or publish start faster: `crust` now loads its build and publish code only when you run `crust build` or `crust publish`.
