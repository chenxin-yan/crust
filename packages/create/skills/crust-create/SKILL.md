---
name: crust-create
description: Build a project generator with @crustjs/create. Use when locating templates in a packaged CLI, merging generated files, handling conflicts or running post-scaffold steps.
---

# Plan the destination before writing

Check the installed `@crustjs/create` declarations. Collect and validate user choices in the host CLI. Pass the finished plan to `scaffold`. Keep installation and Git operations separate so a preview cannot run child processes.

1. **Locate the source.** A relative string follows the user's working directory. For a template published beside an unbundled module, use `new URL("../templates/base", import.meta.url)`. For a Crust-built CLI, ship the directory via `crust.include` and resolve it with `artifactPath` from `crustjs`. Check the distributed files, not just the source tree.
2. **Choose copy or generation.** Use `copy` for a directory of static bytes and executable files. A single leading underscore on a copied filename turns into a dot (`_gitignore` becomes `.gitignore`); symlinks are skipped. Generate variable text in `write`. Its keys are destination-relative, used literally and applied after copying, so a generated `package.json` replaces rather than merges the copied one. Serialize the full object.
3. **Choose a conflict policy.** Default to abort. A destination containing only `.git` counts as empty. With permission to update matching files, use `conflict: "overwrite"`. Reserve `"replace"` for explicit approval to delete everything except `.git`. Use a trusted destination: validation and writes aren't one atomic operation.
4. **Preview first.** Use `await scaffold({ ...plan, dryRun: true })` and inspect the returned `files` list. It still validates conflicts. Apply the same plan without dry run only after approval. After a successful write, pass the same destination to `runSteps(steps, dest, { signal })`. A failed step skips subsequent steps; report which work remains rather than repeating a destructive scaffold.

Test with a temporary destination from an unrelated working directory. Assert preview leaves it untouched, an intentional overlay wins, and an unrelated file survives overwrite. Verify a conflicting default run fails before any installation or Git step.
