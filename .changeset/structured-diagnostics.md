---
"crustjs": minor
---

Define caller advice with `defineDiagnostic(code, make)` and send it with `report(record)` from actions, Context setups and Extension hooks with I/O. Read `outcome.diagnostics` after `run()` and narrow records with the factory's `.is()`.

Renderers can implement `diagnostic(record)`. With `--json`, reported advice, command-line deprecations and `nextSteps()` suggestions now print as separate JSON records on stderr. Text output, results, events and exit codes stay separate. If you construct test doubles, add `diagnostics` to `RunOutcome`, `report` to `InvocationIO` and `lineEnded` to `OutputStream`.
