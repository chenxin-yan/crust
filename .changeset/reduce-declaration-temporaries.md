---
"crustjs": patch
---

Reduce temporary allocations when declaring arguments and flags. Definitions still keep their own frozen copies of choices, aliases and other flag collections.
