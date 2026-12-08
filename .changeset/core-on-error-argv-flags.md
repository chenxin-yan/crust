---
"@crustjs/core": minor
"@crustjs/extensions": minor
---

**Breaking:** after an unknown command or a malformed command line, an Extension's `onError` hook now gets the flags that line gave in `ctx.flags`, with `ctx.sources.flags` saying `argv`; environment fallbacks and defaults are not applied there, and a malformed token gives nothing. Building them may run a supplied flag's `parse` again, so `parse` should have no once-only side effect. `ctx.command` is the last command routing matched, not always the root: `app math ad` gives `math`. A hook that relied on empty `flags` or on the root there must check `ctx.sources.flags` or `ctx.commandPath` instead. `help()`, `json()` and `noColor()` read their flags that way: `-h` in a cluster of known shorts now counts, and a flag typed as a passthrough argument no longer does.
