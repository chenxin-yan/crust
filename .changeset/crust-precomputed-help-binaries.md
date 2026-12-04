---
"@crustjs/crust": minor
---

Bun binaries now also print `--help`, `--version` and `<command> --help` without loading the app when no standard stream is a terminal: the text is embedded in the executable and read only for those argvs. The build renders it with an executable for the build machine compiled like the shipped ones, under the same checks as runtime packages. Node.js binaries still do not precompute, and the build line says so.
