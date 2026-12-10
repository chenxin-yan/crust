---
"@crustjs/core": patch
---

An empty argument where a subcommand is expected, as in `app ""`, now reports `Unknown command ""` instead of an unexpected positional argument.
