---
"@crustjs/openapi": minor
---

**Breaking:** `api preview` no longer shows an `X-Api-Key` header as `<redacted>`. It hides only `Authorization`, `Cookie` and `Proxy-Authorization`, the headers `fetch()` itself drops on a redirect to another origin; it does not call `.auth()`, so a header given on the command line under a name `.auth()` returns shows as given. When a redirect or a next page leaves the API's origin, the client drops those three and the names `.auth()` returns: return a header such as `X-Api-Key` from `.auth()` and it is never sent to another origin.
