---
"@crustjs/utils": patch
---

`@crustjs/utils/search` builds its Unicode word-splitting patterns on first use, so a CLI that bundles `search()` or `@crustjs/mcp` starts about 4 M instructions faster on Node when it does not search.
