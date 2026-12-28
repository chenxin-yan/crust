---
"@crustjs/cli": patch
---

`crust build`, `combine` and `publish` now send [anonymous telemetry](https://crustjs.com/docs/modules/crust#telemetry) by default from the first run, including CI, pipelines and JSON mode. Set `CRUST_TELEMETRY=0` or `DO_NOT_TRACK=1` before running, or use `crust telemetry disable` to opt out of both `crust` and `create-crust`. The first interactive run outside CI shows a notice.

Reports include the host platform and runtime, command outcome, timings, build settings, output size, publish mode and failure stage. Unexpected Crust faults can include a diagnostic code, error type and location in Crust, but not error messages, paths, source text or stack traces. Outside CI, both tools share a monthly activity count without sending an installation ID. CLIs you build with Crust do not send this telemetry.
