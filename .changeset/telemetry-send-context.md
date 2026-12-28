---
"crustjs": patch
---

Configure how long `telemetry()` waits for `send` with `timeoutMs` (default 1000). The callback's second argument now includes `interactive`, `stderr` and `decidedBy` alongside `signal`. The usage event is unchanged.
