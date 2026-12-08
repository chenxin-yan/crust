---
"@crustjs/skills": patch
---

A forced `installSkill()`, or an overwrite approved in `skills install`, no longer deletes or unlinks the skill's own source, or part of it, when an agent folder overlaps that source, such as OpenClaw's project folder `skills/<name>`, or holds a symlink the source path resolves through. Installation now throws instead of replacing it.
