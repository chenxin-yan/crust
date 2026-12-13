---
"@crustjs/crust": patch
---

Node.js runtime packages now scan the shared code cache for files older than 30 days at most once per UTC day, rather than on every cache write. This speeds up writes when many CLIs share the cache directory.
