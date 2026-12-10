---
"@crustjs/store": minor
"@crustjs/auth": minor
"@crustjs/utils": minor
---

**Breaking:** the lock timeout options are spelled like the other timeout options, with the unit. `withLock(path, fn, { timeout })` is now `{ timeoutMs }`, and `credentialStore({ lockTimeout })` from `@crustjs/auth/oauth` is now `{ lockTimeoutMs }`. Defaults and behaviour are unchanged, except that an invalid `lockTimeoutMs` throws `OAuthConfigError` (`invalid-option`) instead of Store's `DEFINITION` error. The old key is ignored, not rejected: TypeScript does not catch every old key; search option builders and spreads too, in TypeScript and JavaScript. The internal `runProcess()` option in `@crustjs/utils/process` is renamed the same way.
