---
"@crustjs/core": patch
"@crustjs/mcp": patch
---

Import `run`, `at`, and `runCommand` from `@crustjs/core` instead of calling them as methods. Use `run(app, path, input, options)`, `at(app, path)`, or `runCommand(context, path, input, options)` inside an action. Bound handles still use `handle.run(input, options)`. Terminal-only apps keep calling `app.execute()` without bundling the programmatic runner.
