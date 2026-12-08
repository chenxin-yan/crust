---
"@crustjs/store": minor
"@crustjs/auth": minor
"@crustjs/utils": minor
---

**Breaking:** the lock timeout options are spelled like the other timeout options, with the unit. `withLock(path, fn, { timeout })` is now `{ timeoutMs }`, and `credentialStore({ lockTimeout })` from `@crustjs/auth/oauth` is now `{ lockTimeoutMs }`. Defaults and behaviour are unchanged. The old key is ignored, not rejected: TypeScript reports it only in an object written at the call, so search option builders and spreads too, in TypeScript and JavaScript. The internal `runProcess()` option in `@crustjs/utils/process` is renamed the same way.
