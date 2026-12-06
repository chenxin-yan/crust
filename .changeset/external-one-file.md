---
"@crustjs/crust": patch
---

A runtime package with `crust.external` now builds each command as one bundle file, so its modules run in the order they do from source: Bun's code splitting could run a module the entry shares with an `import()`ed module before the entry's own imports. The build fails, naming the module, the import and the fix, when a module reached only through `import()` or `require()` statically imports an external, or a module the target runtime lacks such as `bun:sqlite` in a Node package or `node:sea` in a Bun package (Bun's built-ins are those the building Bun loads as built-in, Node's those every Node.js 24 or later lists), that the statically imported modules do not import, because one file would load it at startup; load it with `await import("pkg")` where it is used. An import used only as a type does not count.
