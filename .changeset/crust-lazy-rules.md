---
"@crustjs/crust": patch
---

`crust build` loads more command modules on use, and says more precisely why it keeps one eager:

- A signed literal, such as `const RETRIES = -1` or `priority: -1` in command metadata, no longer counts as code that runs as the module loads.
- A metadata key set to `undefined`, such as `description: undefined`, no longer keeps its module eager with `its command metadata is not plain data`. Deeper in a key's value it still does.
- `core.defineCommand()` on `import * as core from "@crustjs/core"` is a command definition like `defineCommand()`. Such a module stayed eager without a reason.
- The build error for a static import that would load at start-up names a lazy command module by its file, not by an internal `crust-lazy-real:` path.
- The check keeps its reports and import script in the system's temporary directory, so a build that is killed leaves fewer files in the project.
