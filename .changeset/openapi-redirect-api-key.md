---
"@crustjs/openapi": patch
---

An `X-Api-Key` header given with `-H` or to `fetch()` is no longer sent to another origin when a redirect or a next page leads there, even without `.auth()`.
