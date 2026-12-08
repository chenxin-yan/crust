---
"@crustjs/skills": patch
---

`writeSkills()` no longer deletes the working directory or an `extras` directory when `outDir` reaches it through a symlinked parent folder or the `extras` entry is a symlink; it rejects that `outDir` as it already did for the same path spelled directly. An `outDir` inside an `extras` directory is now rejected too, since the build read its previous output as authored files.
