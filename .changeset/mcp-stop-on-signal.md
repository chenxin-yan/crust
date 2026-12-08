---
"@crustjs/mcp": patch
---

`<cli> mcp` closes its server on the first SIGINT or SIGTERM, after finishing any pending writes, even while the client keeps stdin open; it used to keep serving until the client disconnected.
