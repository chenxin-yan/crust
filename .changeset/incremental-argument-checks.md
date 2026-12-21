---
"crustjs": patch
---

Reduce the work TypeScript does for chained `.args()` calls by checking simple additions against the names and ordering constraints of earlier arguments.
