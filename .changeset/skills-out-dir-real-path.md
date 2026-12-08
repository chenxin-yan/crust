---
"@crustjs/skills": patch
---

`writeSkills()` no longer deletes the working directory or an `extras` directory when a symlink anywhere in either path makes them overlap, or when replacing `outDir` would remove a symlink an `extras` path resolves through; it rejects that `outDir` as it already did for the same path spelled directly. An `outDir` inside an `extras` directory is now rejected too, since the build read its previous output as authored files.
