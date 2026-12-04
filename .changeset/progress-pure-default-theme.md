---
"@crustjs/progress": patch
---

A bundle that uses `spinner()`, `progress()` or `progressGroup()` but not the exported `defaultTheme` no longer keeps it: about 100 B gzip smaller.
