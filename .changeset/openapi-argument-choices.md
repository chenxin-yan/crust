---
"@crustjs/openapi": patch
---

A generated command's path and positional arguments now take a string enum as their choices, as its flags do: an invalid value is a usage error instead of a request, and help, completions, skills and MCP list the values.
