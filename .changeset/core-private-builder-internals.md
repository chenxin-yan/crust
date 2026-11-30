---
"@crustjs/core": minor
---

A `Crust` builder no longer has public `_node`, `_ancestorOwnedFlags` or `_clone` members, so they no longer show up in autocomplete or in the published types. The builder's run-time state is held in TypeScript `private` members instead: the instance members `node`, `lineage`, `clone` and `addDefinitions`, and the static methods `materialize` and `runAt`.

These members are private in the types only. JavaScript can still read them at run time, but they are not API and can change in any release.

**Behavior change:** code that read `builder._node` or called `builder._clone()` no longer compiles. At run time `_node` reads `undefined` and `_clone()` throws. A subclass of `Crust` that declares an instance member named `node`, `lineage`, `clone` or `addDefinitions` gets a TypeScript error, and at run time its member replaces the builder's own. A subclass's static `materialize` or `runAt` gets a TypeScript error too, but Core calls `Crust.materialize` and `Crust.runAt` directly, so a subclass's statics never replace them. An instance method named `materialize` or `runAt` is unaffected.

**Type change:** the recipe a command definition holds internally must now return a recipe builder (`CommandRecipeResult`); a record of a builder's run-time fields no longer satisfies `AnyCommandDefinition`.
