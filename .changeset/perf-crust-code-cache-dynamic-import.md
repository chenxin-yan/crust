---
"@crustjs/crust": patch
---

Use the Node.js code cache for bundles with dynamic `import()` calls. The launcher resolves them relative to the installed command, including import attributes. Bundles referencing `eval` or capturing `Function` keep the plain module. Node handles imports in indirectly generated code.
