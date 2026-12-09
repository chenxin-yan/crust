---
"@crustjs/openapi": patch
---

A CLI whose OpenAPI index failed to build or load now puts why into the error of an invocation that fails for another reason first, such as an unknown command, so `--json` prints it too, not only the default `Error:` line.
