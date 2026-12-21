---
"crustjs": patch
---

Reduce TypeScript's work when you pass many commands to one `.add()` call. Each command now supplies the types for its own name and aliases directly.
