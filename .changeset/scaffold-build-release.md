---
"create-crust": minor
---

New projects separate local builds from publishing. `build` stages a runtime package or a binary for this machine. Binary projects also get `build:release` for the configured targets. `release` publishes the staged output without rebuilding.

For Bun binaries, choose Bytecode or AOT (experimental, Bun 1.5+) at the prompt or pass `--no-aot` or `--aot`. AOT builds one target per host; use `crust combine` for a multi-platform release.
