# crustjs

## 0.10.0

### Minor Changes

- [#969](https://github.com/chenxin-yan/crust/pull/969) [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Choose the built-in Help and Config commands by import so CLIs that omit them no longer ship their implementations.
  
  - Replace `help({ command: true })` with `helpWithCommand()` from `crustjs/extensions`.
  - Replace `defineConfig({ ...settings, command: true })` with `defineConfigWithCommand(settings)` from `crustjs/config`.
  - For either factory, remove `command: false` and keep using `help()` or `defineConfig()`. Other options are unchanged.
  
  This release also reduces type-checking work for chains of `.add(command)` calls and avoids repeated flag scans when generating help.

### Patch Changes

- [#970](https://github.com/chenxin-yan/crust/pull/970) [`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Registering independent Contexts and reading a Context repeatedly now do less work. A CLI that uses Contexts also ships a smaller minified runtime. No application changes are needed.

## 0.9.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

- [#940](https://github.com/chenxin-yan/crust/pull/940) [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
  - With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
  - Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
  - Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
  - `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
  - Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
  - Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.

- [#946](https://github.com/chenxin-yan/crust/pull/946) [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Import `createPromptIO`, `encodeKey`, `renderPrompt` and the types `Key`, `NamedKey`, `PromptTestIO` and `RenderedPrompt` from `@crustjs/prompts/testing`. Install `@crustjs/prompts` directly to use these helpers without Core. Import `runInteractive`, `InteractiveKey` and `InteractiveRun` from `crustjs/testing/interactive`.

### Patch Changes

- [#948](https://github.com/chenxin-yan/crust/pull/948) [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Compose styles left to right with `pipe`. Replace `style.bold.red` with `pipe(red, bold)` to preserve nesting. `createStyle({ output })` now returns a composer: use `paint(red)` or `paint(red, bold)` instead of methods. The `style` singleton, `createPlainStyle`, instance and chain types, and raw ANSI pairs are removed.
  
  Use `fg(color)(text)`, `bg(color)(text)` and `link(url, options)(text)`. Stored pipes follow stdout and the environment at call time. Configured composers bind built-in styles, including nested pipes, to settings captured at creation.

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b)]:
  - @crustjs/style@0.7.0
  - @crustjs/progress@0.4.1
  - @crustjs/prompts@0.6.0
  - @crustjs/format@0.1.0
  - @crustjs/store@0.8.0
