---
"@crustjs/skills": patch
---

`writeSkills()` no longer deletes the working directory or an `extras` directory when `outDir` reaches it through a symlinked parent folder; it rejects that `outDir` as it already did for the same path spelled directly.
