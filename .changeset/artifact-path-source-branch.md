---
"@crustjs/utils": patch
---

A CLI built with `crust build` that calls `artifactPath()` no longer carries the code that finds artifacts from source, about 500 bytes gzip less.
