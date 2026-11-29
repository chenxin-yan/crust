---
"@crustjs/core": minor
---

A `Crust` builder no longer has public `_node`, `_ancestorOwnedFlags` or `_clone` members, so they no longer show up in autocomplete or in the published types. The builder's run-time state is held in TypeScript `private` members instead (`node`, `lineage`, `clone`, `addDefinitions`, and the static `materialize` and `runAt`).

These members are private in the types only. JavaScript can still read them at run time, but they are not API and can change in any release.

**Behavior change:** code that read `builder._node` or called `builder._clone()` no longer compiles. At run time `_node` reads `undefined` and `_clone()` throws. A subclass of `Crust` that declares a member with one of the private names above now gets a TypeScript error, and at run time its member would replace the builder's own.
