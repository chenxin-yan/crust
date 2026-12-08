---
"@crustjs/mcp": patch
---

`<cli> mcp` stops serving on the first SIGINT or SIGTERM, even while the client keeps stdin open; it used to keep serving until the client disconnected.
