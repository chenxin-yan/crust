---
"@crustjs/crust": minor
---

Node.js binaries now also print `--help`, `--version` and `<command> --help` without loading the app when no standard stream is a terminal, outside Windows and with `FORCE_COLOR` unset: the text is a single-executable asset read only for those argvs.
