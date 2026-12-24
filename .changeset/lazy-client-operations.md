---
"crustjs": patch
---

Resolve OpenAPI parameters and schemas on the first `call()` for each operation instead of preparing every operation up front. Calling an ID shared by several operations still fails before the client sends a request.
