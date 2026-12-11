---
"@crustjs/crust": patch
---

A Node.js runtime package now keeps a code cache for each top-level command and each boolean flag of the root (such as `--help`), instead of one cache for the whole CLI. The one cache held only the code of whichever command line ran second, so every other command compiled its own code on each start. In the benchmark CLI, `--help` runs about 37% fewer instructions over Node's own start-up; the command that wrote the old cache is unchanged.
