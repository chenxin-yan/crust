---
"crustjs": patch
---

Infer local and inherited flags together to reduce the TypeScript work for commands that register several Extensions. When a hook reads a Context with a generic name, chaining `.flags()` now preserves the provider requirement even with `strictFunctionTypes` disabled.
