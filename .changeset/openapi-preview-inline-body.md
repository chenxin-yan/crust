---
"@crustjs/openapi": minor
---

**Breaking:** `api preview <path>` no longer reads `--body @file`: its body is inline only, so a caller allowed to preview, such as an MCP client given only `api preview`, cannot read files on the host. Pass the file's contents inline instead, such as `--body "$(cat body.json)"`.
