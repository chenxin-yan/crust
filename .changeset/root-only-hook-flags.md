---
"crustjs": minor
---

**Breaking:** Extension `.flags()` now declares root-only flags. Move flags that used the old default or `recursive: true` to `.globalFlags()`. Keep root-only flags in `.flags()` and remove `recursive` from every definition. If a root-only flag `requires` a global flag, call `.globalFlags()` first on the same Extension. Both methods take ordinary `FlagDef` records. Replace `ExtensionFlagDef` with `FlagDef`; when annotating Extension contributions, `ExtensionFlagsDef` now groups records as `{ local?: FlagsDef; global?: FlagsDef }`.

Extension hooks now read only their own in-scope flags and the flags of Contexts they use through `ctx.flags`. A root-only flag is absent on child commands, even when a child reuses its name. Use `ctx.input.flags` for all flags of the selected command, and migrate hook reads of `ctx.args` and `ctx.sources` to `ctx.input.args` and `ctx.input.sources`. The scoped flag view has no prototype: use `Object.hasOwn(ctx.flags, "port")` instead of `ctx.flags.hasOwnProperty("port")`. Command Actions still read `args` and `flags` directly.
