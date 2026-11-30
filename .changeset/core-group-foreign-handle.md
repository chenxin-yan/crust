---
"@crustjs/core": minor
---

A `.group()` block must return the group builder it received or one its calls returned. A block that returns any other value, such as a group builder kept from another block (of the same app or another one) or a `Proxy` of one, throws a `DEFINITION` error with the new reason `foreign-group-handle`. Before, a look-alike threw a `TypeError` and a builder from another block was accepted, so `.group()` returned that block's builder. Like the other run-time definition errors, it is raised wherever the CLI runs.
