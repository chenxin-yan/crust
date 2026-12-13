# Migrate a pre-0.9 app deliberately

Use this checklist only for a requested migration. For an ordinary bug fix, use the project's installed public declarations and preserve its package names. A checked-out skill can be newer than the dependency.

**Stop all writers before upgrading or rolling back** if processes share locked files, including files saved by Crust Config. Older writers can take a live lock by age and overwrite another process's changes. Restart writers only when they all use the same locking protocol.

1. Inventory imports, re-exports, module augmentations, test helpers, generated templates, package scripts, schema paths and bundler configuration. Record a representative command's text, JSON, diagnostics and exit status before changing the dependency graph.
2. Move framework code to `crustjs`. Use the package root for `@crustjs/core` and `crustjs/tooling` for `@crustjs/core/tooling`. Move the following scoped modules to the same suffix under `crustjs/`: `completion`, `config`, `env`, `extensions`, `extensions/prompts`, `man`, `openapi`, `skills` and `testing`. Retarget declaration merging to the module that owns the augmented interface.
3. Split `@crustjs/testing/interactive` **by symbol**, including associated types. Application sessions (`runInteractive`) go to `crustjs/testing/interactive`. Prompt controls (`createPromptIO`, `encodeKey` and `renderPrompt`) go to `@crustjs/prompts/testing`. Declare prompts directly if importing it.
4. Replace `@crustjs/crust` with the dev dependency `@crustjs/cli` and its metadata entry with `@crustjs/cli/metadata`. Keep the executable `crust` and initializer `create-crust`. Remove framework entries from externalization lists. Check for aliases that could cause a second framework copy.
5. Keep standalone packages scoped and declare the ones imported directly. Preserve subpaths such as `@crustjs/auth/oauth` and `@crustjs/store/file`. Check actual versions before touching style or layout: for the function API use `pipe(red, bold)` in place of `style.bold.red`. Layout now comes from `@crustjs/format`; migrate tables to `table(rows, { columns, border: true })` to preserve old borders. Keep `@crustjs/effect` and `@crustjs/mcp` separate and choose integration versions whose peers resolve to the application's framework.

Update the lockfile with the project's package manager. Type-check both app and tests, check extension metadata still type-checks, run focused tests, then compare the built command with the recorded behavior. Review leftover scoped imports by owner rather than applying a global replacement.
