---
"@crustjs/openapi": patch
---

`api preview <path>` no longer reads `--body @file`: its body is inline only, so a caller allowed to preview, such as an MCP client given only `api preview`, cannot read files on the host. Use `api <path> --body @file` to send a file.
