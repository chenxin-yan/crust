---
"@crustjs/cli": minor
---

**Breaking:** Standalone binaries built with Bun 1.5+ now trim the embedded Bun CLI tools by default. Use `--no-trim` or set `crust.trim` to `false` to keep them. Bun 1.4 builds, Node.js builds and runtime packages keep their defaults.

Opt into host-only machine code with `--aot` instead of bytecode. With AOT, trimming also removes unused APIs. Bun considers both features experimental. Binaries that rely on `BUN_BE_BUN=1` should use `--no-aot --no-trim`.
