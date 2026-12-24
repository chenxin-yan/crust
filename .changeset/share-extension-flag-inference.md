---
"crustjs": patch
---

Infer local and inherited flags together to reduce the TypeScript work for commands that register several Extensions. When a hook reads a Context with a generic name, chaining `.flags()` or `.extend()` keeps the provider requirement and the other Extensions’ flags.

With `strictFunctionTypes` disabled, TypeScript can now reject `.add()` inside a generic factory that previously lost the hook requirement. If that happens, add the children after calling the factory with a concrete Context name.
