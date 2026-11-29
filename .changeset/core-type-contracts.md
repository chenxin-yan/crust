---
"@crustjs/core": minor
---

Tighter runtime checks and type contracts in core.

- `.flags()` on a command, Context, or Extension rejects a key whose definition is `undefined` with a `DEFINITION` error (`reason: "invalid-flags"`) instead of failing with a `TypeError`. Omit the key to leave a flag out.
- JSON Schema values are typed as JSON: `standardJsonSchema()` returns `JsonObject | undefined`, a snapshot's `inputSchema` and `outputSchema` are `Readonly<JsonObject>`, and `CommandInputPropertySchema` keywords (including `default`) are `JsonValue`. A schema whose JSON Schema root is not an object now counts as producing no JSON Schema.
- Compile-time brands such as `LocalValueBrand` (from `@crustjs/core/tooling`) are `unknown` when a definition is valid, instead of `{}`, so intersecting a parameter with a brand leaves its type unchanged. Type parameters that start empty, such as the flags and Contexts of a new `Crust`, use the empty record `NoKeys`, now exported from `@crustjs/core` for code that spells such a state; it is the same type as `{}`.
- `AnyCommandDefinition` is exported: any command definition, whatever its name, aliases, input shape, and Context dependencies. Use it in place of `CommandDefinition<any, any, any, any>` to hold or pass definitions; `ExtensionContext.commandPathOf()` and Extension `.add()` take it.
- `AnyContextFactory` and `AnyContextInstance` are interfaces of what every factory and instance holds instead of instantiations with `any`. A value typed `AnyContextFactory` can no longer be called (its options are unknown) or make a double with `.of()` (its value type is unknown, so a wrong value would reach a typed action); its `contextName` still works. Keep the factory's own type to call it or use `.of()`. A helper generic over the factory (`F extends AnyContextFactory`) can still make a double when it takes the value as `Parameters<F["of"]>[0]`.
