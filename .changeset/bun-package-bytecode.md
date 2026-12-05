---
"@crustjs/crust": minor
---

`crust build --bytecode` now works for Bun runtime packages, where it stays off by default. Each command ships a launcher that runs a bytecode build on the Bun that built the package and the plain bundle on any other Bun. In a 30-command benchmark CLI, a run on that Bun executed about 60% fewer instructions at start-up, and the package grew by about 0.4 MB. When a bundle cannot run from bytecode, the build ships the plain bundle and its `Bytecode:` line says why.
