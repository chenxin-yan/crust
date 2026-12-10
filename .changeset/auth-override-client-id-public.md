---
"@crustjs/auth": patch
---

`discover()` with a `clientId` other than the declared one now authenticates as a public client: the declared `clientSecret` is no longer sent with the other client id.
