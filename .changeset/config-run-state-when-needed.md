---
"@crustjs/config": patch
---

A config whose settings every file may hold (only `both` settings, or a single file) no longer sets up per-run warning state on every command, which made each command of such a CLI start slower on Bun.
