---
"@crustjs/crust": patch
"@crustjs/skills": patch
---

`crust build`, `writeSkills()` and `installSkill()` stop with an error naming a path they check for links but cannot follow, although the filesystem finds it, such as an extended UNC path (`\\?\UNC\server\share\…`) on Windows. Spell such a path as `\\server\share\…` instead.
