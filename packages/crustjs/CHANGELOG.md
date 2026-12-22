# crustjs

## 0.14.2

### Patch Changes

- [#1036](https://github.com/chenxin-yan/crust/pull/1036) [`5bae64c`](https://github.com/chenxin-yan/crust/commit/5bae64c765f77b4bfc1e3453a67624cec6525419) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reading a command's metadata no longer sets up snapshot accessors for every child on the first invocation. This reduces startup work for commands such as subcommand help in large CLIs.

- [#1033](https://github.com/chenxin-yan/crust/pull/1033) [`40701db`](https://github.com/chenxin-yan/crust/commit/40701db123ae011da76327dbf7548753ddb83a9f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce the work TypeScript does for chained `.args()` calls by checking simple additions against the names and ordering constraints of earlier arguments.

- [#1035](https://github.com/chenxin-yan/crust/pull/1035) [`5883ee9`](https://github.com/chenxin-yan/crust/commit/5883ee909e0647a253fbf847e9a64787d9ae9cbe) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce command registration work by copying metadata for a rename only when you call `.as()`. Extensions can now look up a command definition without scanning every sibling name.

- [#1032](https://github.com/chenxin-yan/crust/pull/1032) [`a852710`](https://github.com/chenxin-yan/crust/commit/a852710ddc19a2fd88d2e731e75be9204f5f09ee) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript's work when you pass many commands to one `.add()` call. Each command now supplies the types for its own name and aliases directly.

## 0.14.1

No changes in this release.

## 0.14.0

### Patch Changes

- [#1021](https://github.com/chenxin-yan/crust/pull/1021) [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Follow the `skills@1.11.0` registry. Goose now uses the shared `.agents/skills` folder for project installs, and Zencoder uses it for both project and global installs. For an existing Goose project, remove the old `.goose/skills/<name>` symlink only if it points to the shared `.agents/skills/<name>` entry.

## 0.13.0

### Patch Changes

- Updated dependencies [[`46cdd1e`](https://github.com/chenxin-yan/crust/commit/46cdd1e91fce9351fce42181d85a50cc24308682), [`840cf99`](https://github.com/chenxin-yan/crust/commit/840cf99d6aeabc025caa74389f7ce36251e0a273)]:
  - @crustjs/prompts@0.7.1
  - @crustjs/store@0.8.2

## 0.12.0

### Minor Changes

- [#996](https://github.com/chenxin-yan/crust/pull/996) [`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** An omitted optional `variadic: "afterDoubleDash"` argument without a default now gives `undefined` instead of `[]`. Use `args.extra ?? []` to treat both alike. Schemas also receive `undefined` on omission; accept it or supply a schema default if the argument is optional.
  
  A bare `--` or an explicit `[]` in `run()` supplies an empty array with source `argv` or `run`, respectively. Defaults apply only on omission. Required tails without defaults still need at least one value. Ordinary variadics and `"passthrough"` are unchanged.

- [#997](https://github.com/chenxin-yan/crust/pull/997) [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Unattended commands no longer accept preselected prompt answers. For `skills`, supply any missing scope, skill and agent choices with `--scope`, `--skill` and `--agent`, or use `--all` for an entire install or uninstall.
  
  For `create-crust`, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside a repository) `--git` or `--no-git`. The runtime still determines the default build output. Overwriting still requires `--overwrite` without a terminal.

- [#998](https://github.com/chenxin-yan/crust/pull/998) [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `--json` no longer asks questions, even on a terminal. Supply required arguments and flags, and pass `--yes` explicitly when a command requires confirmation. Missing required input produces a JSON validation error on stderr and exits 2 before the action runs.
  
  Renderers can set `interactive: false` to disallow prompts. `canPrompt()` respects this restriction, including in nested terminal scopes. Ask questions after renderer selection, not in `setup`. Programmatic `run()` never prompts. In a non-interactive scope, `runTui()` rejects with `NonInteractiveError` before opening the full-screen UI.

- [#991](https://github.com/chenxin-yan/crust/pull/991) [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Use integer exit codes from 0 to 255 for actions and `onResult` decisions. Other values now fail the invocation instead of letting the shell truncate the code (for example, 256 became success). A thrown error's `exitCode` overrides the default only for integers from 1 to 255. Return counts as data rather than using them as exit codes.

- [#995](https://github.com/chenxin-yan/crust/pull/995) [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `execute()` now skips Extension `onError` hooks on cancellation, including when disposal fails while unwinding an `AbortError`. A generic error printer can no longer hide cleanup failures: they go to `Renderer.cleanup` or stderr. If you want to print an interruption message, do it in the operation that was cancelled.

- [#990](https://github.com/chenxin-yan/crust/pull/990) [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Extension `.flags()` now declares root-only flags. Move flags that used the old default or `recursive: true` to `.globalFlags()`. Keep root-only flags in `.flags()` and remove `recursive` from every definition. If a root-only flag `requires` a global flag, call `.globalFlags()` first on the same Extension. Both methods take ordinary `FlagDef` records. Replace `ExtensionFlagDef` with `FlagDef`; when annotating Extension contributions, `ExtensionFlagsDef` now groups records as `{ local?: FlagsDef; global?: FlagsDef }`.
  
  Extension hooks now read only their own in-scope flags and the flags of Contexts they use through `ctx.flags`. A root-only flag is absent on child commands, even when a child reuses its name. Use `ctx.input.flags` for all flags of the selected command, and migrate hook reads of `ctx.args` and `ctx.sources` to `ctx.input.args` and `ctx.input.sources`. The scoped flag view has no prototype: use `Object.hasOwn(ctx.flags, "port")` instead of `ctx.flags.hasOwnProperty("port")`. Command Actions still read `args` and `flags` directly.

- [#994](https://github.com/chenxin-yan/crust/pull/994) [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `postRun` receives the command's outcome without an `events` array. Use `onEvent` to consume yields as they arrive, or `run()` / `runCommand()` for a bounded call whose outcome includes the event history. `execute()` no longer retains every event for the lifetime of a streaming command.

### Patch Changes

- [#989](https://github.com/chenxin-yan/crust/pull/989) [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineExtension("app:checks").onResult(handler)` to share default exit codes and fallback printers across commands. Hooks see the validated result in registration order. Return `undefined` to decline or an object with `exitCode`, `print`, or both. The first decision wins as a whole. An explicit action code wins over the default, and a result renderer or command printer replaces only the fallback printer.

- [#999](https://github.com/chenxin-yan/crust/pull/999) [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Project skill links now follow upgrades through `node_modules` when the dependency resolves to the running CLI's own package and skills. Run `skills repair --scope project` to migrate working links out of versioned stores and point agent links through the shared folder. Automatic repair still leaves working links alone.
  
  `skills install` asks all overwrite questions before writing links, so cancelling a question no longer leaves a partial installation. New conflicts are skipped with a warning.
- Updated dependencies [[`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/prompts@0.7.0
  - @crustjs/utils@0.6.0
  - @crustjs/progress@0.4.2
  - @crustjs/store@0.8.1

## 0.11.0

### Minor Changes

- [#987](https://github.com/chenxin-yan/crust/pull/987) [`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `Crust` methods now only build an application definition. Import `execute` and `snapshot` from `crustjs` where needed. Replace `await app.execute(options)` with `await execute(app, options)` and `await app.snapshot()` with `await snapshot(app)`. `run(app, ...)` and `at(app, ...)` are unchanged.
  
  Pass a Crust application to `captureExecute`, `runInteractive`, and `writeSkills` rather than an object with an `execute` or `snapshot` method. Replace the `ExecutableApp` type from `crustjs/testing` with `AnyCrust` from `crustjs`. Upgrade `@crustjs/mcp` alongside `crustjs`.

- [#985](https://github.com/chenxin-yan/crust/pull/985) [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Opt into the built-in Help and Config commands by passing the imported command to the base factory. Replace `helpWithCommand()` with `help({ command: helpCommand })` from `crustjs/extensions`, and `defineConfigWithCommand(options)` with `defineConfig({ ...options, command: configCommand })` from `crustjs/config`. Use `help` in section filters. Omit the contribution to leave its implementation out of your bundle.
  
  To rename the command from `completion`, `schema`, `search`, `skills` or `telemetry`, change `command` to `commandName`. For example, use `search({ commandName: "find" })`. Standalone completion renderers ignore `commandName` on shared options and always suggest `completion` in script headers.
  
  Call `skills()` without an empty options object. The factory types `SkillOptions` and `SkillExtension` are now `SkillsOptions` and `SkillsExtension`.

- [#986](https://github.com/chenxin-yan/crust/pull/986) [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Replace `.output(schema)` with `.result(schema)` and `declareOutput<T>()` with `declareResult<T>()`. A result contract validates or describes data without controlling how it prints.
  
  Replace `rendersResult(stdout)` checks with `.print()` after the action. For example, `.action(() => getUsers()).print((users) => table(users))` builds the table only when no Renderer handles the result. Return text from the printer, or write to its `stdout` directly. Returning data from an action alone still prints nothing.
  
  Under `--json`, the JSON Renderer skips `.print()` and forwards explicit action and Context stdout writes to stderr immediately, even for commands with a result schema. Move human views into `.print()` to avoid duplicate output. Update `@crustjs/mcp` alongside `crustjs` for the new result contract.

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
