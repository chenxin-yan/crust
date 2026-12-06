---
"@crustjs/crust": minor
---

Runtime packages built by `crust build` now print `--help`, `--version` and `<command> --help` without loading the app when standard input is the null device and neither stdout nor stderr is a terminal, outside Windows and without `FORCE_COLOR`: the build runs the built CLI for each and ships the text in `bin/<command>.precomputed.json`. The build turns this off for a command, and prints why, when the output reads the environment or differs in another directory, environment or platform. Such a `--help` then runs no Extension hooks or top-level app code; set `"crust": { "precompute": false }` to keep the old behaviour.
