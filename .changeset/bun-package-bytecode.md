---
"@crustjs/crust": minor
---

`crust build --bytecode` now works for Bun runtime packages, where it stays off by default. Each command ships a launcher that runs a bytecode build on the Bun that built the package and the plain bundle on any other Bun, so a run of a 30-command CLI does about 60% less start-up work for about 0.4 MB more. When a bundle cannot run from bytecode, the build ships the plain bundle and its `Bytecode:` line says why.
