---
"@crustjs/utils": patch
---

Avoid looking up `node:fs` for every chunk written to stdout or stderr on non-Windows platforms.
