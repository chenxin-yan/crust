## Design

- Pre-stable: breaking changes are fine. No shims, aliases or deprecations.
- Design for callers. Use bundle size to break ties.
- One public spelling per concept. Keep argument shapes consistent across sibling APIs using the same verb.
- Assume TypeScript callers. Check once: in types where provable, at `crust build` for assembled definitions, at runtime only for input.
- Export only what external callers need. An export can be public API even without internal callers.
- Follow standards or caller declarations instead of guessing.

## Package boundaries

Crust is a CLI framework and a TypeScript terminal ecosystem. Place features by audience.

- Useful without the framework? Keep the `@crustjs/*` library independent of Core. Extend existing libraries first: `table()` in `@crustjs/format` returns text; the command formats its result in `.print()`.
- Framework features belong under `crustjs` subpaths.
- Ship CLI tools separately, as well as integrations requiring third-party dependencies.

## Extensions

- Every first-party Extension must be implementable in a separate package using only public Crust APIs. Core owns lifecycle and composition; never give a built-in a private registration path.
- Give independently useful behavior its own Extension. Share resources explicitly, never install a sibling implicitly, and keep unused siblings out of the bundle. Keep a command with the hooks it needs.
- Use `commandName` to rename a contributed command without changing its Extension id. When every option is optional, let callers omit the options object.
- Make unrelated Extensions order-independent. Collect independent contributions, resolve overlapping handlers by documented precedence, and reject incompatible definitions before invocation.
- Prefer returning a decision over mutating invocation state. For `onResult`, return `undefined` to decline; the first decision wins as a whole.
- Extension `.flags()` declares flags on the attachment command only; use `.globalFlags()` for that command and its descendants. Keep scope off reusable flag definitions.
- Flag ownership follows declarations, not names. In Extension hooks, read owned flags from `ctx.flags` and inspect the routed command through `ctx.input`.
- Coordinate through Core contracts (e.g. the Renderer, Contexts, a section's `literal` flag), never another Extension's flags.
- Add a Core contract only if a CLI without the Extension would use it.
- In `onError`, enrich the error for the selected Renderer. Return a printer only to replace the error line.

## Performance

- Optimize the artifact shipped by `crust build`, not dev startup.
- Bundlers drop unused imports, not methods or option branches. Ship optional features as separate imports. Reserve `Crust` members and action or hook context fields for needs shared by every CLI.
- In Core, reach optional code through the value that needs it (see `contextRuntimeIn()`).
- Prefer static imports from tree-shakeable modules. Reserve `import()` for expensive or side-effectful dependencies and code needed to run but not describe a command. Load it in the branch that uses it.
- In shipped runtime libraries, read Node built-ins where needed with `process.getBuiltinModule("node:fs")`. A single-file bundle can hoist a static import even from a helper loaded with `import()`.
- Bare `require()` can work in a bundle but fails in Node ESM source. Prefer imports for CommonJS too. Reserve `createRequire(import.meta.url)` for synchronous access to packages installed at runtime.

## Paths

Resolve once at the public boundary, pass absolute paths inward and document the base in JSDoc. Use `@crustjs/utils/path` for path resolution.

- User input (flags, positionals, prompts, `@path`, Crust env vars): working directory, expand `~`. Use `type: "path"` or `resolveUserPath`; `expandHome` for immediate reads.
- Code options: working directory or the function's `cwd`. Use `resolvePathLike` for `URL` support.
- `package.json`: require relative paths within the project root (`isWithin`).
- Shipped files: `artifactPath()` from `crustjs`.
- Persistent state (`createStore`'s `dirPath`, `XDG_*`): absolute only.
- Other tools' env vars: follow the owning tool's rules.

## Tests

- Put package and app tests under `test/`, grouped by feature when helpful. Use `*.test.ts` for Vitest, `support/` for shared helpers, `fixtures/` for inputs and child programs, and `consumer/` only for an isolated project.
- One file: `pnpm test --run <file>` from its package. `pnpm exec vp test run <file>` skips prerequisites; use it only with current `dist/` and `.crust/` outputs.
- Type tests (`*.test-d.ts`): `pnpm check:types` from the package or root, not `vp test`. In `packages/crustjs`, use `*.variance.test-d.ts` for tests that must also pass with `strictFunctionTypes` off.
- Tests run on Node. Spawn `bun` with an explicit timeout for Bun-only behavior.
- Pin host state the test relies on (umask, `TMPDIR`, `TERM`).
- Tag platform, registry and runtime-version tests with `@module-tag` (see `testTags` in `vite.shared.ts`) instead of CI file lists or env switches.
- Set bundle, startup and import budgets beside the feature's tests using `packages/crust/test/support/perf-budget.ts`.

## Documentation and releases

- For landing page, docs UI or brand changes, read [DESIGN.md](DESIGN.md).
- Update `apps/docs/content/docs/` alongside behavior or API changes. For docs edits, package descriptions or docs validation, read `apps/docs/README.md`.
- Edit English docs sources only. CI enforces this; the release PR owns generated translations.
- Keep each package’s authoring skill in `skills/<name>/` current with its public API and tested docs examples.
- Guides cover what, when and how. Options belong in the reference.
- Package READMEs: `package.json` description, install or run command and docs link only. `create-crust` also documents initializer options.
- Add a changeset only for user-visible changes. Never edit `CHANGELOG.md`.
