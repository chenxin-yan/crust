---
"@crustjs/core": patch
---

A built CLI evaluates an Extension's `.sections()` callback when a command's documentation is first read (`--help`, `ctx.rootCommand`, `app.snapshot()`), not on every run. An ordinary command no longer pays for a section that reads files: with `skills()` and 31 packaged skills, a run read every `SKILL.md` before and reads none now. From source the callback still runs when the app prepares, so a mistake in a section shows at once, and `crust build` evaluates every section as before.
