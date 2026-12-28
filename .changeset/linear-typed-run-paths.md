---
"crustjs": patch
---

Reduce TypeScript's work for typed `run()` and `at()` calls. Checking a valid path no longer repeats work for every sibling command.
