---
"@crustjs/crust": patch
---

`crust build` no longer fails when the run that imports command modules to decide which load on use (`crust.lazy`) ends before it reports, as when a module calls `process.exit()` unless the entry's set-up code ran first. Every command module is then bundled eagerly, and the build prints one `Kept eager: all command modules: …` line with the first line the process printed, when it printed one.
