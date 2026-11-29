---
"@crustjs/core": minor
---

A `.group()` block that returns something other than the group builder it received, or one its calls returned (such as a `Proxy` of it), throws a `DEFINITION` error with the new reason `foreign-group-handle` instead of a `TypeError`. Like the other run-time definition errors, it is raised wherever the CLI runs.
