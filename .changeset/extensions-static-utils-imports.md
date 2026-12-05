---
"@crustjs/extensions": patch
---

`json()`, `jsonInput()`, `telemetry()` and `updateNotifier()` import `@crustjs/utils` statically, as `@crustjs/core` already does. Built CLIs get slightly smaller.
