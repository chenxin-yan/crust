---
"@crustjs/openapi": patch
---

A generated command prints the text body of a non-JSON response that `defineApi`'s `fetch` option returns from another Fetch implementation, as it does for the runtime's own `Response`. It used to pass that response object to `unwrap` and print it as JSON.
