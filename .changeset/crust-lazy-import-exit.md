---
"@crustjs/crust": patch
---

`crust build` no longer fails when a module ends the process while the build imports command modules to decide which load on use (`crust.lazy`), such as a module that calls `process.exit()` unless the entry's set-up code ran first. Every command module is then bundled eagerly, and the build prints one `Kept eager: all command modules: …` line with the first line the process printed.
