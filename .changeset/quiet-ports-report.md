---
"@crustjs/cli": patch
---

Add optional usage telemetry for interactive `crust build`, `combine` and `publish` runs. The first run shows a notice without sending. Use `crust telemetry disable`, `CRUST_TELEMETRY=0` or `DO_NOT_TRACK=1` to opt out. This does not instrument CLIs built with Crust.
