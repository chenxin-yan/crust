---
"@crustjs/core": patch
"@crustjs/config": patch
"@crustjs/extensions": patch
---

Import `bindInput(ctx, input)` and `bindText(ctx, input, options?)` from `@crustjs/core` instead of calling methods on the hook context. Replace `extension.defaults(hook)` with `withDefaults(extension, hook)`. Extensions that only observe or render a command no longer pull in structured input binding.
