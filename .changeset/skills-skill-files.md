---
"@crustjs/skills": minor
---

`skillFiles(options?)` builds skills without managing their links: `crust build` writes the generated skill and authored `extras` under `skills/`, as `skills()` does, and the CLI gets no `skills` command, no link repair before commands, and no `Agent skills` help section. Use it when a package manager owns the links into agent directories. It takes the `extras`, `name`, `description`, and `generated` options (new type `SkillFilesOptions`) and shares the id of `skills()`, so `only: [skillFiles]` targets the skills renderer. A Crust-built CLI that registers it carries none of the package's code: no command, link repair, renderer, or agent catalogue. Relative `extras` paths of both `skills()` and `skillFiles()` now resolve against the working directory when the Extension is created, not when its build hook runs.
