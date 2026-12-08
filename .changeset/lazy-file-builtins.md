---
"@crustjs/prompts": patch
"@crustjs/man": patch
"@crustjs/skills": patch
---

A CLI that imports `editor()`, `writeManPage()` or `writeSkills()` no longer loads `node:fs/promises`, `node:os` or `node:path` at start-up; the function loads them when it runs.
