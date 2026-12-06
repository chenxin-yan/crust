---
"@crustjs/crust": minor
---

Bun binaries now also print `--help`, `--version` and `<command> --help` without loading the app when standard input is the null device and neither stdout nor stderr is a terminal, outside Windows and with `FORCE_COLOR` unset: the text is embedded in the executable and read only for those argvs. The build renders it with an executable for the build machine compiled like the shipped ones, under the same checks as runtime packages. Only the binary for the build machine's own target carries it, because Bun builds the platform and architecture into the executable and a binary for the other C library can tell which it runs on.
