---
"@crustjs/effect": patch
---

`handler()`'s type parameters are constrained by `CrustCommandContext` and `unknown` instead of `any`. Inference for `.action(handler(...))` is unchanged.
