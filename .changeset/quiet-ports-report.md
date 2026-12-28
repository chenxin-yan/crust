---
"@crustjs/cli": patch
---

Report anonymous usage for `crust build`, `combine` and `publish` by default, including the first run, CI, pipelines and JSON mode. The first interactive run outside CI shows a notice. Outside CI, the CLI and `create-crust` share a local marker to count active installations once per UTC month without sending an installation ID. Use `crust telemetry disable`, `CRUST_TELEMETRY=0` or `DO_NOT_TRACK=1` to opt out. This does not instrument CLIs built with Crust.
