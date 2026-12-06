---
"@crustjs/crust": patch
---

Two `crust build`s that download the same Node binary at once no longer embed a partly unpacked one: the second build now waits for the first. Before, such a binary built without error and crashed on start.
