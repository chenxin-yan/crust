---
"crustjs": minor
---

**Breaking:** Extension hooks now read only their own in-scope flags and the flags of Contexts they use through `ctx.flags`. A root-only flag is absent on child commands, even when a child reuses its name. Use `ctx.input.flags` for all flags of the selected command, and migrate hook reads of `ctx.args` and `ctx.sources` to `ctx.input.args` and `ctx.input.sources`. Command Actions are unchanged.
