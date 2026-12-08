---
"@crustjs/crust": minor
---

`crust build` now loads a command module (a file that only exports `defineCommand()` commands) when one of its commands runs, so other commands no longer load its dependencies at startup. Its top-level code, and that of the modules it imports, runs only then: a dependency that registers a global or a polyfill as it loads no longer does so for the other commands. The build prints each command with whether its module loads on use, and under `Kept eager` the reason for each command module it leaves as it was, or one line for all of them, such as when `crust.bunPlugins` is set. Set `"crust": { "lazy": false }` to turn it off; `--no-validate` also builds without it.
