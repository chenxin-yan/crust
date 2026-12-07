---
"@crustjs/skills": patch
---

Commands other than `skills` start faster: Node built-ins load only when used, and the check before each command reads no `SKILL.md` unless a shared link is broken. A packaged `SKILL.md` that cannot be read is now reported only when a link needs repair, or by the `skills` command.
