---
"@crustjs/auth": patch
---

The browser login now always listens on a loopback address: a `hosts` or `ports` array with an empty slot is refused as `invalid-option`, and a change to the array after `createAuth()` or `createAuthorizationSession()` checked it no longer changes where the callback listener binds.
