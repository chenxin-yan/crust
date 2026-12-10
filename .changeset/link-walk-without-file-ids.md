---
"@crustjs/utils": patch
"@crustjs/crust": patch
"@crustjs/skills": patch
---

On a filesystem that reports file ID zero for every entry, such as some network shares, `crust build` and `@crustjs/skills` now tell entries apart by their real path, spelled as the filesystem spells it. `crust build` used to accept a `bin` entry inside `.crust/`, and a `crust.include` directory that reaches `.crust/` through a symlink, there; it now rejects both, as it does elsewhere. `writeSkills()` used to refuse every `outDir` there, and `installSkill()` every folder it had to replace; both now refuse only one that overlaps. Two paths that differ only in letter case or Unicode normalization count as one there, since the volume may ignore either. On any filesystem, a path the check cannot follow although the filesystem finds it, such as an extended UNC path (`\\?\UNC\server\share\…`) on Windows, now stops `crust build`, `writeSkills()` and `installSkill()` with an error naming it rather than going unchecked; spell it as `\\server\share\…` instead.
