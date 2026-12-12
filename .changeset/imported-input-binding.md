---
"@crustjs/core": patch
"@crustjs/config": patch
"@crustjs/extensions": patch
---

**Breaking change in a patch release:** Core now ignores the return value of `.defaults()` hooks, so it silently skips stored defaults supplied by older versions of `@crustjs/config`. Older prompt and JSON input hooks can throw when they call removed context methods. Upgrade `@crustjs/config` and `@crustjs/extensions` alongside Core and migrate custom hooks, or pin Core to `0.8.0` until you can.

Import `bindInput(ctx, input)` and `bindText(ctx, input, options?)` from `@crustjs/core` instead of calling methods on the hook context. Keep `.defaults()` in the chain and call `bindDefaults(ctx, values)` inside the hook instead of returning values. Extensions that only observe or render a command no longer pull in structured input binding.
