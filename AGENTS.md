## Tests

- Vitest via Vite+: `import { describe, expect, it, beforeEach, afterEach, vi } from "vite-plus/test"`; `pnpm run test` from the root runs every project (CI runs the same command), `pnpm exec vp test run [file]` in a package. CI host selection and slow-test categories are Vitest tags (`testTags` in `vite.shared.ts`); mark a file with a `@module-tag` comment, not a CI file list or an environment switch.
- Tests run on Node. Exercise Bun-only behavior (`Bun.build`, compile, PTY) by spawning `bun` as a subprocess with an explicit timeout.
- Unit tests: co-located (`src/foo.test.ts` beside `src/foo.ts`)
- Compile-only type tests: co-located `src/foo.test-d.ts`; enforced by `pnpm run check:types` (tsc), not collected by `vp test`.
- Integration/smoke tests: package-local `packages/<pkg>/tests/`
- Budgets (what a package costs a built CLI): state one as a contract from `packages/crust/tests/perf-budget.ts`, `bundleBudget` (text a minified bundle must not or must contain), `startupBudget` (packages and built-ins a built CLI loads for a command line) or `importBudget` (what a module imports at startup), in a package-local test, typically `tests/bundle.test.ts` or `tests/startup.test.ts`; `packages/tui/tests/bundle.test.ts` is the smallest.

## Performance

Performance targets the shipped artifact (after `crust build` bundling or compilation); unbundled dev-mode startup is not an optimization goal.

Shape an API for the person using it; bundle size decides between shapes that serve them equally.

A bundler drops an unused import and keeps every method, and every branch behind an option. What a CLI carries:

- An import (an Extension, a Context, a helper function): only when the CLI imports it.
- A member of `Crust`, or of the context an action or a hook receives: always. Add one only when every CLI needs it.
- Code behind an option of something it imports: always, whatever the option's value.

Inside Core, reach optional code through the value that needs it, as `contextRuntimeIn()` reaches the Context runtime a Context carries, so that a program without such a value has no reference to the code.

Builder methods infer state from the receiver; return types get no wrapper aliases.

Import statically from modules split for tree-shaking; `import()` only a dependency with side effects, or code to load when an action runs, not when its command is described.

Lint (`no-restricted-imports`, `crust/*` in `lint/`) enforces lazy built-ins, the build marker and `isTerminal()`.

## Paths

A relative path resolves against the place it was written. Resolve it once at the public boundary, pass absolute paths inward, and state the base in the option's JSDoc. Helpers, with the details in their JSDoc: `@crustjs/utils/path`.

- End user (flag, positional, prompt, `@path`, Crust env var): working directory, `~` expanded. Use `type: "path"`, else `resolveUserPath` or `expandHome`.
- Code (function option): working directory or the function's own `cwd`. Use `resolvePathLike` where a `URL` is accepted.
- `package.json` field: project root, relative only, kept inside with `isWithin`.
- Shipped with the CLI: `artifactPath("templates/base")`.
- Persistent state (`createStore` `dirPath`, `XDG_*`): absolute only. Another tool's env var (`CLAUDE_CONFIG_DIR`): as that tool reads it.

## Documentation

Update relevant docs/code comments in the same change as the code. Stale docs = bug.

Doc surfaces:

- `apps/docs/content/docs/guide/*.mdx` — conceptual guides
- `apps/docs/content/docs/modules/*.mdx` — per-package reference
- `apps/docs/content/docs/api/*.mdx` — public API reference

Package READMEs are npm landing pages that point at the hosted docs, the source of truth: the `package.json` description, the command that installs or runs the package, and a `## Documentation` link to its page. Behavior, API, options, and examples go in `apps/docs`; edit a README only when its description, command, or docs link changes. Exception: `create-crust`'s README owns the initializer's options, and the docs link to it.

Before submitting:

- Examples in changed docs compile against the new API
- Cross-links resolve; `meta.json` updated if pages added/removed/reordered

## Changesets

Do not edit `CHANGELOG.md` manually. Run `pnpm run changeset` to record user-visible changes; release tooling consumes them. Skip changesets for changes with no end-user behavior impact (internal refactors, tests, docs, CI, tooling).
