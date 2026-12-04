---
"@crustjs/crust": minor
---

`crust build` now loads a command module (a file that only exports `defineCommand()` commands) when one of its commands runs, so other commands no longer load its dependencies at startup. The build prints the modules it changed, and one `Kept eager:` line with the reason for each command module it leaves as it was. Set `"crust": { "lazy": false }` to turn it off.
