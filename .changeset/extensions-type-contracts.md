---
"@crustjs/extensions": minor
---

Tighter type contracts in the stock Extensions. Some code that compiled before no longer does.

- `NextStep`'s `command` is an `AnyCommandDefinition` from `@crustjs/core` instead of `CommandDefinition<any, any, any, any>`. It has a `string` `name` and no `.as()`, so code that calls `.as()` on a step's command, or reads its name as a literal type, stops compiling. The `nextSteps` Context's `add(definition, input)` still types `input` from the definition. `add()` also takes a definition typed `AnyCommandDefinition`, but without input, since it has no shape to check input against.
- `telemetry({ command })` with a non-literal `string` name returns an `Extension` whose command list is `ReadonlyArray<AnyCommandDefinition>` instead of `ReadonlyArray<CommandDefinition<any, any, any, any>>`, so assigning it to a variable annotated with the old list type stops compiling. `schema({ command })` and `search({ command })` with a non-literal name change the same way. A literal or omitted `command` is unaffected.
- `CommandSchema`'s `output` is a `Readonly<JsonObject>` (from `@crustjs/utils/json`), the type of the snapshot's `outputSchema` it copies, instead of `Readonly<Record<string, unknown>>`. Code that builds a `CommandSchema` with an `output` that is not typed as JSON stops compiling.
