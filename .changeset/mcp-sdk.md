---
"@crustjs/mcp": patch
---

Update the MCP server SDK to 2.6.0. Requests with invalid protocol parameters now return `InvalidParams` (`-32602`) instead of an internal error.
