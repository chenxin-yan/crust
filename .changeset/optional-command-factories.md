---
"crustjs": minor
---

Choose the built-in Help and Config commands by import so CLIs that omit them no longer ship their implementations.

- Replace `help({ command: true })` with `helpWithCommand()` from `crustjs/extensions`.
- Replace `defineConfig({ ...settings, command: true })` with `defineConfigWithCommand(settings)` from `crustjs/config`.
- For either factory, remove `command: false` and keep using `help()` or `defineConfig()`. Other options are unchanged.

This release also reduces type-checking work for chains of `.add(command)` calls and avoids repeated flag scans when generating help.
