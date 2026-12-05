---
"@crustjs/crust": patch
---

A runtime package with `crust.external` now builds each command as one bundle file, so its modules run in the order they do from source: Bun's code splitting could run a module the entry shares with an `import()`ed module before the entry's own imports. The build fails, naming the module, the package and the fix, when a module reached only through `import()` or `require()` statically imports an external that no statically imported module imports, because one file would load it at startup; load it with `await import("pkg")` where it is used.
