---
"@crustjs/effect": minor
---

**Breaking:** `handler()`'s type parameters are constrained by `CrustCommandContext` and `unknown` instead of `any`. Inference for `.action(handler(...))` is unchanged, but a `handler()` defined outside `.action()` no longer types its input's `ctx` as `any`: reading `ctx.config` there is a compile error until the input is annotated with the Contexts it reads, for example `(input: CrustCommandContext<any, any, { config: Config }>)`.
