---
"@crustjs/auth": patch
---

A CLI that calls `createAuth()` no longer pays for it in commands that never sign in: the client loads Node built-ins and resolves its credentials file on first use. A `PATH` error from an unusable state directory now comes from the first method that needs the file, not from `createAuth()`.
