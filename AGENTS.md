## Design

- Pre-stable: recommend the cleanest design. A breaking change is fine; no shims, aliases or deprecations.
- Shape an API for the person using it; bundle size decides between shapes that serve them equally.
- One public spelling per concept: the same verb takes the same argument shape across sibling APIs.
- Check a mistake once: in types when TypeScript can prove it, at `crust build` for assembled definitions, at runtime only for input. Assume TypeScript callers.
- Export only what an outside caller needs. An export nothing in this repo imports may still be public API.
- Follow the standard or what the caller declared; keep no hand-maintained guesses.

## Extensions

- An Extension is self-contained and never reads another Extension's flags. Extensions cooperate through Core's contracts (the Renderer, `rendersResult(stdout)`, Contexts, a section's `literal` flag).
- Core gains a contract only when a CLI without that Extension would use it.
- In `onError`, add to the error and let the selected Renderer print; return a printer only to replace the error line, as help does.

## Performance

- Optimize the shipped artifact (after `crust build`), not unbundled dev startup.
- A bundler drops unused imports, not methods or option branches. Ship optional features as separate imports (Extension, Context, helper); add a member to `Crust` or to an action or hook context only when every CLI needs it.
- In Core, reach optional code through the value that needs it (as `contextRuntimeIn()` does), so a program without that value drops it.
- Import statically from modules split for tree-shaking; use `import()` only for a dependency with side effects, or for code an action needs and describing its command does not.

## Paths

A relative path resolves against the place it was written. Resolve it once at the public boundary, pass absolute paths inward, and state the base in the option's JSDoc. Helpers: `@crustjs/utils/path`.

- End user (flag, positional, prompt, `@path`, Crust env var): working directory, `~` expanded (`type: "path"`, else `resolveUserPath` or `expandHome`).
- Code option: working directory or the function's own `cwd` (`resolvePathLike` where a `URL` is accepted).
- `package.json` field: project root, relative only, kept inside with `isWithin`.
- Shipped with the CLI: `artifactPath("templates/base")`.
- Persistent state (`createStore` `dirPath`, `XDG_*`): absolute only. Another tool's env var (`CLAUDE_CONFIG_DIR`): as that tool reads it.

## Tests

- Run one file with `pnpm exec vp test run <file>` from its package.
- Tests run on Node; exercise Bun-only behavior (`Bun.build`, compile, PTY) by spawning `bun` with an explicit timeout.
- Mark an OS-specific or slow test file with `@module-tag` (`testTags` in `vite.shared.ts`), not a CI file list or an environment switch.
- Pin the host state a test depends on (umask, `TMPDIR`, `TERM`).
- Compile-only type tests (`*.test-d.ts`) are checked by `pnpm run check:types`, not `vp test`.
- State bundle, startup and import budgets with `packages/crust/tests/perf-budget.ts`, in the package's own `tests/`.

## Documentation

- Change `apps/docs/content/docs/` (`guide/`, `modules/`, `api/`) in the same change as the behavior or API.
- A guide says what a thing is, when to use it, then how; its options live in the reference.
- A package README holds the `package.json` description, the install or run command, and the docs link; everything else goes in `apps/docs`. Exception: `create-crust`'s README owns the initializer's options.

## Changesets

Add a changeset only for a user-visible change. Never edit `CHANGELOG.md`.
