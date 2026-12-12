---
"@crustjs/core": patch
"@crustjs/mcp": patch
---

**Breaking change in a patch release:** An install that allows `@crustjs/core@^0.8.0` can pick up this change without a manifest edit. Existing `app.run()` calls will fail, including tool calls from older versions of `@crustjs/mcp`. Upgrade MCP alongside Core, or pin Core to `0.8.0` until you migrate.

Import `run`, `at`, and `runCommand` from `@crustjs/core` instead of calling them as methods. Use `run(app, path, input, options)`, `at(app, path)`, or `runCommand(context, path, input, options)` inside an action. Bound handles still use `handle.run(input, options)`. Terminal-only apps keep calling `app.execute()` without bundling the programmatic runner.
