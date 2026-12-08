---
"@crustjs/openapi": minor
---

**Breaking:** `api preview` no longer shows an `X-Api-Key` header given with `-H` as `<redacted>`. It redacts `Authorization`, `Cookie` and `Proxy-Authorization`, the same headers the client drops when a redirect or a next page leaves the API's origin, which are the ones `fetch()` itself drops. No other header name is guessed to hold a credential: return a header such as `X-Api-Key` from `.auth()` and it is never sent to another origin.
