---
"@crustjs/core": minor
---

`CommandValues` names the argument or flag values, by name, of a command whose definitions are known only at run time: `Readonly<Record<string, unknown>>`, since a `parse` function or a Standard Schema can return any value. `ParsedCommandArgv.args` and `.flags` and the `values` of `parseCommandInput()` (`@crustjs/core/tooling`) use it; the types are unchanged.
