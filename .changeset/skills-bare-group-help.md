---
"@crustjs/skills": minor
---

**Breaking:** bare `my-cli skills` no longer installs. It was shorthand for `skills install`, so a run without a terminal, where prompts answer with their defaults, wrote links into agent directories. It now behaves as any command group: with `help()` registered it prints its help, and otherwise it fails with `Missing command. Available: install, uninstall, repair` and exit code `2`. Run `my-cli skills install`, which takes the same flags (`--scope`, `--all`, `--agent`, `--skill`); the group itself takes none, and `SkillCommandDefinition` no longer declares them or an action. The `Agent skills` help section names `skills install` when the packaged skills are missing or unreadable.
