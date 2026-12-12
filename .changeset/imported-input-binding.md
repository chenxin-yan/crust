---
"@crustjs/core": patch
"@crustjs/config": patch
"@crustjs/extensions": patch
---

Import `bindInput(ctx, input)` and `bindText(ctx, input, options?)` from `@crustjs/core` instead of calling methods on the hook context. Keep `.defaults()` in the chain and call `bindDefaults(ctx, values)` inside the hook instead of returning values. Extensions that only observe or render a command no longer pull in structured input binding.
