---
"@crustjs/mcp": patch
---

`<cli> mcp` closes its server on the first SIGINT or SIGTERM, even while the client keeps stdin open; it used to keep serving until the client disconnected.
