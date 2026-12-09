---
"@crustjs/extensions": patch
---

Under `json()`'s `--json`, the text a command that declares `.output()` printed with `stdout()` is dropped before its result is written, so when writing the result fails, such as on a closed pipe, that text no longer goes to stderr with the error. The result replaces the text whether or not it reached stdout.
