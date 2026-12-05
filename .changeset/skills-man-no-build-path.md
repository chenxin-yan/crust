---
"@crustjs/skills": patch
---

Man pages and other files `crust build` writes no longer contain the build's temporary directory in the `Agent skills` section: they list each skill by name and description, and two builds produce the same man page. `--help` of the installed CLI still shows where its skills are.
