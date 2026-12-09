---
"@crustjs/skills": patch
---

`writeSkills()` no longer deletes the working directory or an `extras` directory when a symlink anywhere in either path makes them overlap, or when replacing `outDir` would remove a symlink an `extras` path resolves through; it rejects that `outDir` as it already did for the same path spelled directly, with a message that now says the two directories overlap instead of that the `extras` directory is inside `outDir`. An `outDir` inside an `extras` directory is now rejected too, since the build read its previous output as authored files.
