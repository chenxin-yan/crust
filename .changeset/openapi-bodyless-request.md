---
"@crustjs/openapi": patch
---

A request without a body or with a string body no longer loads `node:util`, which saves about 5 M instructions per request on Bun.
