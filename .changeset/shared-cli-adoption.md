---
"@crustjs/cli": patch
"create-crust": patch
---

Count completed scaffolds and distinguish CI from local activity. Both tools share the opt-out saved with `crust telemetry disable` and count active installations outside CI once per UTC month without sending an installation ID. Set `CRUST_TELEMETRY=0` to opt out before the first run.
