---
"crustjs": minor
"@crustjs/mcp": minor
---

**Breaking:** `Crust` methods now only build an application definition. Import `execute` and `snapshot` from `crustjs` where needed. Replace `await app.execute(options)` with `await execute(app, options)` and `await app.snapshot()` with `await snapshot(app)`. `run(app, ...)` and `at(app, ...)` are unchanged.

Pass a Crust application to `captureExecute`, `runInteractive`, and `writeSkills` rather than an object with an `execute` or `snapshot` method. Replace the `ExecutableApp` type from `crustjs/testing` with `AnyCrust` from `crustjs`. Upgrade `@crustjs/mcp` alongside `crustjs`.
