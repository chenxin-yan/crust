---
"@crustjs/skills": patch
---

A forced `installSkill()`, or an overwrite approved in `skills install`, no longer deletes the skill's own source when an agent folder is that source, such as OpenClaw's project folder `skills/<name>`. Installation now throws instead of replacing it.
