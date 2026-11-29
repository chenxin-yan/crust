---
"@crustjs/core": minor
---

Tighter runtime checks and type contracts in core.

- `.flags()` on a command, Context, or Extension rejects a key whose definition is `undefined` with a `DEFINITION` error (`reason: "invalid-flags"`) instead of failing with a `TypeError`. Omit the key to leave a flag out.
- JSON Schema values are typed as JSON: `standardJsonSchema()` returns `JsonObject | undefined`, a snapshot's `inputSchema` and `outputSchema` are `Readonly<JsonObject>`, and `CommandInputPropertySchema` keywords (including `default`) are `JsonValue`. A schema whose JSON Schema root is not an object now counts as producing no JSON Schema.
- A `json` flag or argument whose value holds a number too large for a double (`1e999`, which `JSON.parse` reads as `Infinity`) fails with a `PARSE` error instead of passing `Infinity` on as a JSON value.
- Compile-time brands such as `LocalValueBrand` (from `@crustjs/core/tooling`) are `unknown` when a definition is valid, instead of `{}`, so intersecting a parameter with a brand leaves its type unchanged. Type parameters that start empty, such as the flags and Contexts of a new `Crust`, are documented as the empty record `NoKeys`; it is the same type as `{}`.
- `AnyCommandDefinition` is exported: any command definition, whatever its name, aliases, input shape, and Context dependencies. Use it in place of `CommandDefinition<any, any, any, any>` to hold or pass definitions; `ExtensionContext.commandPathOf()` and Extension `.add()` take it.
- `AnyContextFactory` and `AnyContextInstance` are interfaces of what every factory and instance holds instead of instantiations with `any`. A value typed `AnyContextFactory` can no longer be called (its options are unknown); its `.of()` and `contextName` still work.
