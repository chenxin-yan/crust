# Contributing to Crust

Check existing [issues](https://github.com/chenxin-yan/crust/issues) and pull requests before starting. For large changes, open an issue to discuss the approach first.

## Setup

Install [mise](https://mise.jdx.dev/getting-started.html), then from your cloned repository:

```sh
mise trust
mise install
```

Activate mise in your shell, or prefix the commands below with `mise exec --`. mise provides Node, Bun, and the pnpm version pinned in `package.json#packageManager`.

```sh
pnpm install
```

Run `pnpm install` again after switching branches if dependencies changed. Scripts stop on a stale install instead of updating it. When resolving dependencies, pnpm requires releases to be at least 24 hours old.

## Development

- `packages/` — published packages
- `apps/docs/` — documentation site
- `apps/telemetry/` — first-party CLI and website event collector
- `scripts/` — private workspace for repository automation and its tests
- `lint/` — private workspace for this repository's own lint rules (the `crust` plugin) and their tests

Run these commands from the repository root:

```sh
pnpm check               # Check types, formatting, lint, unused code and inline translations
pnpm check:fix           # Apply formatting and safe lint fixes, then rerun check
pnpm test --run          # Build packages, stage both CLIs and run every test project once
pnpm build               # Build libraries and stage the crust and create-crust CLIs
pnpm dev                 # Start the docs site
pnpm -C apps/docs build  # Build the site and check the prerendered pages
pnpm -C apps/telemetry build  # Build the collector and dry-run Wrangler
```

`pnpm check` runs each workspace's compiler checks before building all libraries for type-aware linting. This catches missing prerequisites that a full build could hide. `pnpm check:fix packages/style` limits edits to that directory, then rechecks the whole workspace. It does not remove unused exports or translate content.

A lint rule of our own is one file in `lint/rules/` with its `RuleTester` test beside it, added to the plugin in [`lint/index.ts`](lint/index.ts). The root [`vite.config.ts`](vite.config.ts) is the only place that turns it on, in the `overrides` entry for the files it applies to. The rule's JSDoc and its report message are its documentation.

### Tests

In each package or app, put tests in `test/` alongside `src/`. Group them by feature when helpful. For example, `packages/crustjs/test/command/` contains both `crust.test.ts` and `crust.test-d.ts`.

- Use `*.test.ts` for tests that run with Vitest. Import from `vite-plus/test`. This includes tests that invoke a compiler.
- Use `*.test-d.ts` for compiler-only checks. Run them with `pnpm check:types`, not Vitest.
- Keep local helpers in the test file. Put shared helpers in `test/support/`, inputs and child programs in `test/fixtures/`, and isolated consumer projects with their own TypeScript configuration in `test/consumer/`.

### Focused runs

Use `pnpm run` to list commands. `check:<subject>` runs a focused check. `lint` and `format` each have a matching `:fix` command. Use the package test script even for one file after a fresh install: it builds the prerequisites first.

```sh
pnpm check:types                    # TypeScript across all workspaces
pnpm --filter crustjs check:types   # TypeScript for one package
pnpm check:deps                     # Knip: unused files, exports and dependencies
pnpm lint packages/style
pnpm format:fix packages/style
pnpm -C packages/style test --run test/bundle.test.ts
pnpm -C packages/crust run stage    # Stage one CLI in .crust/
```

Put contributor commands in `package.json` and their prerequisites and caching in `vite.config.ts`. The `:task` suffix distinguishes a [Vite Task](vite.shared.ts) definition from its script. Library builds, CLI staging, compiler checks and the root `check:task` (`vp check`) are cached. Tests, fixes and the docs build run fresh. Use `pnpm exec vp run --dry-run -vv @crustjs/style#test:task` to inspect prerequisites and cache hits. Replace `--dry-run -vv` with `--no-cache` to rebuild and rerun. Cache hits restore saved files but can leave extra files in `dist/` or `.crust/`.

For a quick rerun from the package directory, `pnpm exec vp test run <file>` skips prerequisites. Use it only when the built files are current. At the root, `pnpm test` runs every project in one Vitest run. Use `pnpm test --run --project crust-scripts` to select one project. A path filter like `scripts/` can match another project's files.

CI runs the same root command. Linux runs every test; the macOS and Windows jobs run the tests tagged for them. Every project declares the same tags from `testTags` in [`vite.shared.ts`](vite.shared.ts), so a tagged file also runs from its package. They are set per file with a `@module-tag` comment, or per suite with the `tags` option:

| Tag       | Meaning                                                                                   |
| --------- | ----------------------------------------------------------------------------------------- |
| `windows` | Also runs in the Windows CI job                                                           |
| `macos`   | Also runs in the macOS CI job                                                             |
| `network` | Installs packages from a registry; `pnpm test --run --tags-filter '!network'` skips them  |
| `mise`    | Runs the oldest supported Node.js or Bun through mise; skipped without mise, except on CI |

For documentation changes, run the docs gates in [`apps/docs/README.md`](apps/docs/README.md#validation).

A test that needs a tool which may be missing locally skips itself (`skipIf`, or `context.skip(condition, reason)`). On CI every tool is installed, so a missing one fails instead of passing by skipping.

## Pull Requests

Open PRs against `main` and keep each change focused.

- Follow existing TypeScript/ESM conventions; let Oxlint and Oxfmt handle style. Use `pnpm check:fix` to apply fixes.
- Add or update [tests](#tests) for changed behavior.
- Update documentation when public behavior or APIs change.
- Run `pnpm check` and relevant tests before submitting.
- Explain what changed, why, and how you tested it in the PR description.

## Changesets

For user-visible changes to published packages, add a changeset:

```sh
pnpm exec changeset
```

Choose the smallest accurate version bump and describe the user-facing change, including migration steps if needed. Do not edit package versions or changelogs manually.

Docs, tests, internal refactors, and maintenance without user-facing impact do not need a changeset.

## Reporting Issues

[File an issue](https://github.com/chenxin-yan/crust/issues) with a minimal reproduction, expected and actual behavior, and your Bun, Node.js, and OS versions.

Report security vulnerabilities privately through [GitHub Security Advisories](https://github.com/chenxin-yan/crust/security/advisories/new), not public issues.
