---
"@crustjs/skills": minor
---

**Behavior change:** the `skills` command no longer answers to `skill`. Run `my-cli skills`; to keep the old name, pass `skills({ command: "skill" })`. `SkillCommandDefinition` takes one type argument, the command name.
