---
"@crustjs/extensions": patch
---

`json()`, `jsonInput()`, `telemetry()` and `updateNotifier()` import `@crustjs/utils` statically, as `@crustjs/core` already does. A CLI built with `crust.external` (a split build) no longer has Core cut into many start-up chunks: the 30-command benchmark CLI loads 3 files instead of 6 and runs about 7% faster on Node. Single-file builds get slightly smaller.
