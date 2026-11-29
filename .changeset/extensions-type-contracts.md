---
"@crustjs/extensions": patch
---

Tighter type contracts in the stock Extensions.

- `NextStep`'s `command` is an `AnyCommandDefinition` from `@crustjs/core` instead of `CommandDefinition<any, any, any, any>`, and so is the open command list of `telemetry({ command })` with a non-literal name. `nextSteps().add(definition, input)` still types `input` from the definition.
