---
"@crustjs/core": patch
"@crustjs/extensions": patch
"@crustjs/completion": patch
"@crustjs/mcp": patch
"@crustjs/man": patch
"@crustjs/skills": patch
---

Let bundlers drop unused Extension and Context factories. Built CLIs skip definition checks already made at build time and freezing of internal prepared nodes, while still copying the caller's argument and flag definitions.
