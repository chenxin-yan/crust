---
"@crustjs/openapi": minor
---

**Breaking:** `api preview <path>` no longer reads `--body @file`: its body is inline only, so a caller allowed to preview, such as an MCP client given only `api preview`, cannot read files on the host. Pass a JSON body inline instead, such as `--body "$(cat body.json)"`; a body that starts with `@` or is `-` is refused, so such a text body cannot be previewed.
