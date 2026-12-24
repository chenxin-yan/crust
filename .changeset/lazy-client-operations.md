---
"crustjs": patch
---

Prepare request details on the first `call()` for each OpenAPI operation without converting schemas used only for command generation. Calling an ID shared by several operations still fails before the client sends a request.
