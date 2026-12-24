---
"crustjs": patch
---

Stop `commandPathOf()` at the first matching parent so a later deferred sibling cannot break a successful lookup.
