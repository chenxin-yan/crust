---
name: crust-create
description: Use when building a project generator with @crustjs/create, including packaged templates, conflicts and post-scaffold steps. For a new Crust app, use create-crust instead.
---

# Plan the destination before writing

Validate choices in the host CLI. Give `scaffold` a complete plan. Keep installation and Git separate so preview cannot run child processes.

1. **Locate the source.** A relative string follows the user's working directory. For a template published beside an unbundled module, use `new URL("../templates/base", import.meta.url)`. For a Crust-built CLI, ship the directory via `crust.include` and resolve it with `artifactPath` from `crustjs`. Check the distributed files, not just the source tree.
2. **Copy static files; generate variable text.** `copy` preserves executables and skips symlinks. A single leading `_` on a filename becomes `.` (`_gitignore` → `.gitignore`). Use `write` for literal `_layout.tsx` or generated text. Its destination-relative keys apply last, so supply the whole `package.json`, not a patch.
3. **Choose a conflict policy.** Default to abort. A destination containing only `.git` counts as empty. With permission to update matching files, use `conflict: "overwrite"`. Reserve `"replace"` for explicit approval to delete everything except `.git`. Use a trusted destination: validation and writes aren't one atomic operation.
4. **Preview first.** Use `await scaffold({ ...plan, dryRun: true })` and inspect the returned `files` list. It still validates conflicts. Apply the same plan without dry run only after approval. After writing, run authorized steps with `runSteps(steps, dest, { signal })`. Skip Git initialization inside a repository. Never request an initial commit in a prefilled directory: `git add .` includes existing files. On failure report remaining steps rather than repeating a destructive scaffold.

Test with a temporary destination from an unrelated working directory. Assert preview leaves it untouched, an intentional overlay wins, and an unrelated file survives overwrite. Verify a conflicting default run fails before any installation or Git step.
