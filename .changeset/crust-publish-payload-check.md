---
"@crustjs/crust": patch
---

`crust publish` now checks, before it contacts npm, that every command's `bin/<command>.js`, the files a runtime package's launcher runs from (such as its code cache or bytecode bundle), and every platform binary the launcher starts are regular files in their staged package. `manifest.json` now records those launcher files as `root.beside`. A stage missing one used to publish a version with no runnable command, which a rerun then skipped as already published. `crust publish` refuses a runtime package staged by an older version: run `crust build` again.
