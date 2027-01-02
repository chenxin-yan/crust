# @crustjs/prompts

## 0.7.3

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0

## 0.7.2

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.
- Updated dependencies [[`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db)]:
  - @crustjs/format@0.1.1
  - @crustjs/style@0.7.1

## 0.7.1

### Patch Changes

- [#1011](https://github.com/chenxin-yan/crust/pull/1011) [`46cdd1e`](https://github.com/chenxin-yan/crust/commit/46cdd1e91fce9351fce42181d85a50cc24308682) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts now restore the terminal and reject with `signal.reason` if the signal aborts during setup or the first render, instead of waiting for input. Cancelling a prompt discards buffered keystrokes so they cannot answer a later question.

## 0.7.0

### Minor Changes

- [#997](https://github.com/chenxin-yan/crust/pull/997) [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Prompt `default` values are interactive suggestions only. When `canPrompt()` is false, prompts now reject with `NonInteractiveError` instead of returning a default, including `confirm({ default: true })`. Pass a supplied answer as `initial` to skip interaction but keep validation, or choose an unattended fallback in your own code. Crust argument and flag defaults are unchanged.

- [#998](https://github.com/chenxin-yan/crust/pull/998) [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `--json` no longer asks questions, even on a terminal. Supply required arguments and flags, and pass `--yes` explicitly when a command requires confirmation. Missing required input produces a JSON validation error on stderr and exits 2 before the action runs.
  
  Renderers can set `interactive: false` to disallow prompts. `canPrompt()` respects this restriction, including in nested terminal scopes. Ask questions after renderer selection, not in `setup`. Programmatic `run()` never prompts. In a non-interactive scope, `runTui()` rejects with `NonInteractiveError` before opening the full-screen UI.

### Patch Changes

- Updated dependencies [[`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/utils@0.6.0

## 0.6.0

### Minor Changes

- [#946](https://github.com/chenxin-yan/crust/pull/946) [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Import `createPromptIO`, `encodeKey`, `renderPrompt` and the types `Key`, `NamedKey`, `PromptTestIO` and `RenderedPrompt` from `@crustjs/prompts/testing`. Install `@crustjs/prompts` directly to use these helpers without Core. Import `runInteractive`, `InteractiveKey` and `InteractiveRun` from `crustjs/testing/interactive`.

### Patch Changes

- [#948](https://github.com/chenxin-yan/crust/pull/948) [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Compose styles left to right with `pipe`. Replace `style.bold.red` with `pipe(red, bold)` to preserve nesting. `createStyle({ output })` now returns a composer: use `paint(red)` or `paint(red, bold)` instead of methods. The `style` singleton, `createPlainStyle`, instance and chain types, and raw ANSI pairs are removed.
  
  Use `fg(color)(text)`, `bg(color)(text)` and `link(url, options)(text)`. Stored pipes follow stdout and the environment at call time. Configured composers bind built-in styles, including nested pipes, to settings captured at creation.

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b)]:
  - @crustjs/style@0.7.0
  - @crustjs/format@0.1.0

## 0.5.0

### Minor Changes

- [#871](https://github.com/chenxin-yan/crust/pull/871) [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `editor({ initial })` is now `editor({ content })`, the text the file starts with. An options object held in a variable can still compile with the old key and opens an empty file, so search option builders too.

- [#869](https://github.com/chenxin-yan/crust/pull/869) [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `prompts()` Extension moved from `@crustjs/prompts/extension` to `@crustjs/extensions/prompts`. Change the import, and install `@crustjs/extensions` if you used only Core and prompts. `@crustjs/prompts` no longer has a `@crustjs/core` peer.

- [#870](https://github.com/chenxin-yan/crust/pull/870) [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `createPrompts()`, `CreatePromptsOptions` and `PromptsInstance` are removed. To share a theme, keep the overrides in one object and pass it as `theme` to each prompt that takes one: `const shared = { prefix: magenta }; await input({ message, theme: shared });`. Where a call also passed its own `theme`, merge the two: `theme: { ...shared, ...overrides }`. The object is read at each call rather than copied once, so do not change it between prompts. A custom prompt passes the same object as `theme` to `runPrompt()` and receives the resolved theme as the last argument of `render`, `renderSubmitted` and `renderCancelled`. Where you read `prompts.theme` outside a prompt, use `{ ...defaultTheme, ...theme }`.

- [#881](https://github.com/chenxin-yan/crust/pull/881) [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a Standard Schema result of `{ issues: [] }` is a failure everywhere, as the Standard Schema specification defines it: only an absent or `undefined` `issues` is success. A schema that returns an empty `issues` list on success must return `{ value }` instead.
  
  - **`@crustjs/core`:** an argument or flag whose schema returns it fails with `VALIDATION` at `flags.<name>` (or `args.<name>`), and the action does not run. Before, the raw value reached the action. `bindText(..., { validate: true })` now refuses it too, and `parseValue()` and an `.output()` schema report it as one line, `Validation failed`.
  - **`@crustjs/utils`:** `normalizeStandardIssues([], prefix)` returns one issue, `{ message: "Validation failed", path }` at the prefix, instead of none.
  - **`@crustjs/prompts`:** a prompt whose `schema` returns it rejects the input with `Validation failed`. Before, the input was accepted.
  - **`@crustjs/store`:** a field whose schema returns it fails with the message `Validation failed` instead of an empty one.
  - **`@crustjs/env`:** a variable whose schema returns it is rejected. Before, its text was returned unvalidated.

- [#869](https://github.com/chenxin-yan/crust/pull/869) [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `@crustjs/prompts/testing` is removed. Import `createPromptIO`, `renderPrompt`, `encodeKey` and the types `Key`, `NamedKey`, `PromptTestIO`, `RenderedPrompt` from `@crustjs/testing/interactive`, and install `@crustjs/testing` (which needs `@crustjs/core`) to test a custom prompt. `@crustjs/testing/interactive` no longer needs `@crustjs/prompts`.

### Patch Changes

- [#817](https://github.com/chenxin-yan/crust/pull/817) [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A CLI that imports `editor()`, `writeManPage()` or `writeSkills()` no longer loads `node:fs/promises`, `node:os` or `node:path` at start-up; the function loads them when it runs.

- [#860](https://github.com/chenxin-yan/crust/pull/860) [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A cancelled prompt now always rejects, and attempts every step of restoring the terminal, even when a write to the output throws (such as `EPIPE`) or disabling raw mode throws. When drawing the cancelled frame (`renderCancelled`) or restoring the terminal throws, the prompt rejects with a `SuppressedError` whose `error` is the first such error and whose `suppressed` is the cancellation reason, so a Crust command cancelled with Ctrl+C still exits 130 and reports the cleanup failure. A prompt that fails, such as when `render` throws, and then fails to restore the terminal rejects the same way, with its own error as `suppressed`.

- [#860](https://github.com/chenxin-yan/crust/pull/860) [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A prompt whose input ends, such as at end of file on stdin, now cancels with an `AbortError` once the keys already read are handled, instead of waiting forever. An input that closes before its end cancels the prompt at once, and one that fails rejects it at once with its error.

- [#779](https://github.com/chenxin-yan/crust/pull/779) [`373a8b9`](https://github.com/chenxin-yan/crust/commit/373a8b9c713ca7e39962e9f890b74b6ecfe544fa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Importing `@crustjs/prompts` no longer slows down commands that never prompt: the grapheme segmenter and `node:readline` load when a prompt first needs them, and an unused default theme drops from a bundle. A built CLI that imports a prompt starts about 97 M instructions faster on Node and 27 M on Bun.

- [#778](https://github.com/chenxin-yan/crust/pull/778) [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.
  
  `canPrompt()` without injected streams now asks file descriptors 0 and 2 as well as `process.stdin` and `process.stderr`, and reports a terminal only when both checks do. Replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, therefore no longer makes it report a terminal when either descriptor is redirected; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/style@0.6.0

## 0.4.0

### Minor Changes

- [#768](https://github.com/chenxin-yan/crust/pull/768) [`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.
  
  - `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
  - An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.
  
  **Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on a `COMMAND_NOT_FOUND` `CrustError`: the constructor hides it on the details it is given. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.
  
  **Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.
  
  **Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.
  
  `@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.

- [#746](https://github.com/chenxin-yan/crust/pull/746) [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `prompts()` asks after every Extension's `preRun` check passed, whatever the `.extend()` order, so a login check listed after it refuses the run before anything is asked. A `preRun` check therefore never sees an answer; validation and the action do.

- [#713](https://github.com/chenxin-yan/crust/pull/713) [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `canPrompt(io?)` reports whether a prompt can ask here, the rule every prompt and the `confirmation()` Extension follow: the resolved input and output are both TTYs, and `CI` is unset unless the input was injected (through `io` or `withTerminalIO()`, as `runInteractive()` does).
  
  - Breaking: `isTTY()` and `assertTTY()` are removed. Use `canPrompt()`; it also checks the output stream.
  - Behaviour change: under `CI`, a prompt on the process terminal no longer asks; it returns its `default` or rejects with `NonInteractiveError`, as the `confirmation()` Extension already did, since a CI job can run on a pseudo-terminal nobody answers.

- [#713](https://github.com/chenxin-yan/crust/pull/713) [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/prompts` adds two helpers:
  
  - `editor({ initial, filename }, io?)` opens `$VISUAL`, else `$EDITOR`, on a temporary file holding `initial`, resolves with the file's text when the editor exits, and removes the file. `filename` must be a file name, not a path. It rejects with `NonInteractiveError` where no prompt can ask, rejects when no editor is set or the editor fails, and stops the editor when the invocation is cancelled.
  - `openUrl(url)` opens an `http` or `https` URL with the system launcher, the URL passed as one argument without a shell, and resolves `false` instead of throwing when the URL is refused or no launcher starts. `@crustjs/auth`'s `openBrowser()` now applies its `https`-only rule on top of the same launcher, which lives in `@crustjs/utils/process`.

- [#731](https://github.com/chenxin-yan/crust/pull/731) [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New entry `@crustjs/prompts/extension` with the `prompts()` Extension and a `prompt: "question"` key on arguments and flags. With `prompts()` in `.extend()`, a command asks on a terminal for each value that has a `prompt` and no value before its action runs: yes or no for a boolean, a list for `choices`, several picks for `choices` with `multiple` or `variadic`, otherwise text, converted as the same word on the command line and asked again with the command line's error when it does not convert. A default is preselected. A value from argv, an environment variable, or `--input` is never asked for, and nothing is asked under typed `run()` or where `canPrompt()` is false, so the command's own "Missing required" error still applies there.
  
  `@crustjs/core` is an optional peer dependency, needed only by the new entry; the main entry never loads it. See [Ask for missing values](https://crustjs.com/docs/modules/prompts#ask-for-missing-values).

- [#713](https://github.com/chenxin-yan/crust/pull/713) [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompt fixes:
  
  - Keys typed ahead in the same chunk as the submitting Enter are kept for the next prompt on the same input, so a pasted `one⏎two⏎` answers two prompts instead of one. A Ctrl+C or Ctrl+D typed after that Enter cancels the next prompt, not the one that just submitted.
  - After the terminal is resized, the next redraw counts the frame's rows at the new width instead of leaving stale rows. The fake terminal of `createPromptIO()` (`@crustjs/prompts/testing`) rewraps its screen on `resize()`, as most terminal emulators do, so a test sees the same redraw.
  - A redraw counts a two-column character that does not fit in the last column as starting a new row, as the terminal wraps it, so no stale row is left behind.
  - Ctrl+D cancels a prompt like Ctrl+C, rejecting with an `AbortError`.
  - A cancelled prompt (Ctrl+C, Ctrl+D, or an aborted `signal`) replaces its frame with a cancelled line, such as `✗ Project name?`. Custom prompts draw theirs with the new optional `renderCancelled` of `runPrompt()`; `PREFIX_CANCELLED` (`✗`) is exported.
  - `multiselect()` and `multifilter()` check `required`, `min`, and `max` on an `initial` value and on the `default` they return without a terminal, rejecting like `input()` does, for example `default value rejected: Select at least 2 items`.
  - A `default` or `initial` outside literal `choices` of `select()`, `multiselect()`, `filter()`, or `multifilter()` is reported on that option, naming the allowed values (`Type '"bogus"' is not assignable to type '"eslint" | "prettier"'`), instead of as a mismatch of `choices`.

- [#721](https://github.com/chenxin-yan/crust/pull/721) [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute()` and `runInteractive()` both take argv, run it through `execute()`, and resolve to `{ stdout, stderr, exitCode }`. Their `env` option replaces the whole process environment for the run. See [Testing](https://crustjs.com/docs/guide/testing). **Breaking:** `runInteractive(app, argv, options)` replaces `runInteractive(app, path, input, options)`, captured text keeps its final newline, `env` replaces `process.env` instead of feeding flags' `env` fallbacks, and core's `run()` and `execute()` no longer take an `env` option.
  
  - `runInteractive(app, argv, options)` runs argv on a fake terminal, as a user types it. `done` resolves to `{ stdout, stderr, exitCode }` and never rejects: a failure is its rendered error and exit code. For a typed result, call `app.run(path, input)`.
  - The handle gains `resize(columns, rows)`, which resizes the terminal and emits `resize`, and `cancel()`, which cancels the run as Ctrl-C does (exit code 130). A `waitFor()` that times out cancels the run too, so a failing test does not leave the environment replaced. `keys()` takes named keys and `ctrl+<letter>` only, so `keys("entr")` is a compile error instead of a run-time throw.
  - Captured `stdout` and `stderr` are exactly what was written: `stdout("a")` captures `"a\n"`.
  - `env` replaces `process.env` for the run and restores it afterwards, so settings, config and state directories, app code reading `process.env`, and child processes read only these variables too. `{}` is an empty environment, `{ ...process.env, NAME: "value" }` changes one variable, and an `undefined` value is left out. The new `cwd` option sets the working directory the same way. A run that replaces either while another run is active throws.
  - `withEnv(env, fn)` runs `fn` with the environment replaced and keeps its result's type, for typed `app.run()` tests: `await withEnv({}, () => app.run(["deploy"], input))`.
  - Core: the `env` option of `run()` and `execute()` is removed. Flags' `env` fallbacks read `process.env`; isolate a test with `withEnv()` or the helpers' `env` option.
  - `@crustjs/prompts/testing`: `createPromptIO()` gains `resize(columns, rows)`, and its output reports `rows` (24 at first).

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/core@0.7.0
  - @crustjs/style@0.5.0

## 0.3.1

### Patch Changes

- [#655](https://github.com/chenxin-yan/crust/pull/655) [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts, spinners, progress indicators, and `runSteps()` now honor cancellation, and spinner frames no longer stick to log lines.
  
  - Inside a Crust command they follow the invocation's `signal` without passing it. `TerminalIO` (and `withTerminalIO()`) gains a `signal`, so `input({ message }, { signal })` also works. Spinners and progress indicators take a `signal` option, and so does `runSteps()`.
  - **Behavior change:** a `SIGTERM`, a Ctrl-C delivered as a signal, or an aborted `execute({ signal })` cancels a waiting prompt. The prompt shows the cursor again, turns raw mode off, and rejects with `signal.reason`. It no longer hangs, and the terminal is no longer left raw with the cursor hidden.
  - **Behavior change:** `runSteps()` sends `SIGTERM` to the running step's child on abort. Once it exits, it rejects with `signal.reason` and skips the remaining steps. A child still running 5 seconds later gets `SIGKILL`, so a step that ignores `SIGTERM` cannot hang the command. On Windows the child's whole process tree ends at once. Ctrl-C and `SIGTERM` no longer finish the step and exit `0`, and no longer print `exited with code null`.
  - **Behavior change:** inside a Crust command, a spinner or progress indicator's default `sigint: "exit"` handler leaves Ctrl-C to Crust. When the signal aborts, the indicator stops with `✗` and its current message, unless your own `stop()` in the same turn renders its final line, such as `bar.stop("error", "Cancelled")` in a `finally`. The frame no longer freezes, and your final line is no longer dropped. Under any other `SIGINT` listener the indicator stops the same way a turn after the signal and leaves ending the process to that listener. A `SIGINT` the process inherited as ignored stays ignored.
  - An action's default `stdout()`/`stderr()` line now erases a live spinner or progress frame first and redraws it below the line. Lines like `⠙ Running build (0/5)pkg-a: built` no longer appear.
  - `updateNotifier()` stops its registry check as soon as Ctrl-C or `SIGTERM` cancels the run, instead of waiting up to `timeoutMs`.

- [#656](https://github.com/chenxin-yan/crust/pull/656) [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `schema <cmd> --json` and the MCP `schema` tool work again for commands whose `.output()` is a Zod schema. Command Snapshots now carry a plain JSON copy of each JSON Schema, so `outputSchema` no longer keeps the non-enumerable `~standard` key that Zod attaches and the JSON output check rejected.
  
  TypeScript now catches a definition that compiles but fails on every run: a schema whose input type cannot accept the value the parser hands it, such as `{ type: "string", schema: z.number() }`, is a compile error (`FIX_SCHEMA_INPUT`); write `z.coerce.number()` or a pipeline that starts from a string. A narrower input such as `z.enum([...])` still compiles. A helper that is generic over the schema itself, such as `<S extends StandardSchemaV1>(schema: S) => defineFlag({ type: "string", schema })`, no longer compiles, because the input type is not known there: type its parameter as `StandardSchemaV1<string | undefined, Out>` (from `@standard-schema/spec`), or as `StandardSchemaV1<unknown, Out>` to also take schemas whose input is `unknown`, such as a stored `z.coerce.number()`.
  
  Typed `run()` and `handle.run()` now type `onEvent`'s event like the outcome's `events`. Under `exactOptionalPropertyTypes`, optional fields that are often filled from optional flags accept an explicit `undefined`: prompt options such as `initial`, `default`, `placeholder`, and `theme`; typed `run()` arguments, flags, and `raw`; and `nextSteps` steps.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/utils@0.3.1
  - @crustjs/style@0.4.1

## 0.3.0

### Minor Changes

- [#567](https://github.com/chenxin-yan/crust/pull/567) [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: prompts use the shared terminal IO names.
  
  - `PromptIO`, `PromptInput`, and `PromptOutput` are renamed to `TerminalIO`, `TerminalInput`, and `TerminalOutput`, the same types `@crustjs/progress` exports.
  - The `withPromptIO()` alias is removed; use `withTerminalIO()`, which it pointed to.
  - `resolvePromptIO()` is no longer exported; `runPrompt()` applies the same explicit, ambient, then process stream order.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#515](https://github.com/chenxin-yan/crust/pull/515) [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `process.exit()` while a prompt is active restores raw mode and, for synchronous output sinks, the cursor.
  
  The fake terminal behind `createPromptIO()` and `renderPrompt()` (`@crustjs/prompts/testing`) now wraps text at its 80 columns by display width, so `screen()` matches a real terminal for long lines and wide characters.
  
  Text longer than 80 columns is now split across rows in `screen()` (and in `@crustjs/testing`'s `runInteractive()` screen), so assertions that match across the wrap point need to join the rows first.

- [#513](https://github.com/chenxin-yan/crust/pull/513) [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Decide default theme colors from the stream a prompt or spinner writes to instead of stdout. Prompts and spinners on a terminal stderr are now colored when stdout is piped, and redirected stderr no longer receives ANSI escapes when stdout is a terminal. `NO_COLOR` and `FORCE_COLOR` apply as before; theme functions you pass are unchanged.

- [#514](https://github.com/chenxin-yan/crust/pull/514) [`1a688e6`](https://github.com/chenxin-yan/crust/commit/1a688e64357a522fbd9add9cd6054b102a517f11) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `input()` and `password()` now run `validate` on `initial` values; `input()` also validates non-interactive `default` values, throwing `initial value rejected: …` / `default value rejected: …` like the `schema` path already did.
  
  Prompts render only when both their input and their output are TTYs. With a redirected output (for example `mycli 2> log.txt`, or `app.run()` without injected terminal IO) they return `default` or reject with `NonInteractiveError` instead of drawing into the stream and waiting for keys. Custom outputs must set `isTTY: true` to render prompts.
  
  `select()`, `multiselect()`, `filter()`, and `multifilter()` reject a `default` or `initial` outside literal `choices` at compile time instead of widening the result type. Dynamic choice arrays and explicit type arguments are unchanged.
  
  Also fixes:
  
  - Multiselect `a` (toggle all) clears the selection when `max` is reached.
  - Tab and other control characters are no longer inserted into text input, password, and filter queries. Ctrl+J submits like Enter: `runPrompt()` reports it as `return`.
  - Fuzzy match highlighting lands on the right characters when lowercasing changes a label's length (for example `İ`).
  - `input()` with a `schema` shows the submitted text instead of `String(output)` (such as `[object Object]`).

- [#589](https://github.com/chenxin-yan/crust/pull/589) [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `createPlainStyle()`: plain style functions (`bold`, `red`, …) with fixed settings. It takes the same options as `createStyle()` and gives the same output, without chaining, `open`/`close`, or `fg`/`bg`, so importing it does not bundle the chain engine. Pass `overrides: { isTTY }` to decide color for a stream other than stdout. Its return type, `PlainStyle`, is exported.
  
  The default themes of `@crustjs/prompts` and `@crustjs/progress` use it to decide color from their own output stream, so apps that use prompts or spinners no longer bundle the chain engine. Output is unchanged.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468), [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d), [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0
  - @crustjs/style@0.4.0

## 0.2.6

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - List prompts with no choices no longer render a stray `...` scroll indicator.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `filter()` now renders choice `hint`s, matching `select()`, `multiselect()`, and `multifilter()`.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `password()` now shows one mask character per typed character, including emoji and other astral code points.
- Updated dependencies [[`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14)]:
  - @crustjs/style@0.3.6

## 0.2.5

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/style@0.3.5
  - @crustjs/utils@0.2.1

## 0.2.4

### Patch Changes

- [#463](https://github.com/chenxin-yan/crust/pull/463) [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Edit supplementary Unicode characters such as emoji in text prompts without splitting surrogate pairs

- [#463](https://github.com/chenxin-yan/crust/pull/463) [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix multiselect with empty choices bypassing required/min validation
- Updated dependencies [[`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/utils@0.2.0
  - @crustjs/style@0.3.4

## 0.2.3

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/utils@0.1.0

## 0.2.2

### Patch Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ignore pending key-handler results after prompt cleanup so a failed render cannot leave stale output in a replacement prompt.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Constrain plain-string `Choice<T>` values to `T & string`, so `select<number>`, `filter<number>`, `multiselect<number>` and `multifilter<number>` (and literal-union `T`) reject strings that could not be a `T` value instead of submitting a string where the caller was promised another type. Object choices, literal-tuple narrowing, widened `string[]` choices, and generic wrappers are unchanged. Callers relying on the previously accepted unsound strings must use `{ label, value }` objects or widen `T`.
  
  `runPrompt()` now catches errors thrown by a deferred re-render and rejects the prompt promise after restoring raw mode, the cursor, and stream reservations, instead of surfacing an uncaught timer exception with the prompt left pending.
- Updated dependencies [[`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73)]:
  - @crustjs/style@0.3.2

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.
- Updated dependencies [[`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d)]:
  - @crustjs/style@0.3.1

## 0.2.0

### Minor Changes

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: themed prompt instances, injectable terminal IO, and typed choice results.
  
  - `setTheme`, `getTheme`, and `createTheme` are removed. Migrate global themes to `const p = createPrompts({ theme })`; `p` exposes every prompt plus its resolved `theme` for custom renderers. Theme resolution is `defaultTheme` ← instance ← per-call; `runPrompt` accepts an optional partial theme. `CreatePromptsOptions` and `PromptsInstance` are exported.
  - Ctrl+C rejects with a `DOMException` named `"AbortError"` instead of `CancelledError`; check `err.name === "AbortError"`.
  - Prompts and `runPrompt` accept optional `PromptIO` (`{ input?, output? }`). `withTerminalIO(io, fn)` shares streams with prompts and `@crustjs/progress` in an async scope; `withPromptIO` is an alias. Resolution is explicit IO → ambient scope → `process.stdin`/`process.stderr`. `resolvePromptIO(io?)` exposes the resolved streams; `isTTY(input?)`/`assertTTY(input?)` default to the resolved input. `PromptIO`, `PromptInput`, and `PromptOutput` are exported.
  - New `@crustjs/prompts/testing` provides `renderPrompt`, `createPromptIO`, and `encodeKey` for fake-terminal tests with `type()`, `keys()`, `screen()`, and `answer`. Exported types include `Key`, `NamedKey`, `PromptTestIO`, and `RenderedPrompt`; named keys autocomplete, while control keys and single characters remain accepted.
  - `select`, `multiselect`, `filter`, and `multifilter` infer literal choice-value unions for strings and `{ label, value }` choices; widened arrays retain their wider type. `ChoiceValue` is exported.
  - `input`/`password` accept Standard Schema through `schema`; migrate `validate: schema` to `schema`. `validate` is function-only and cannot combine with `schema` (checked statically and at runtime). Non-`undefined` validator returns are now ignored rather than raising `TypeError`; throw an error to reject input.
  - Deprecated spinner re-exports and the `@crustjs/progress` dependency are removed; import spinner APIs directly from `@crustjs/progress`.
  - Custom renderers gain `renderTextWithCursor`, `highlightMatches`, `renderChoiceList`, and glyph exports `PREFIX_SYMBOL`, `PREFIX_SUBMITTED`, `CURSOR_INDICATOR`, `SCROLL_INDICATOR`, `CHECKBOX_CHECKED`, and `CHECKBOX_UNCHECKED`. `formatPromptLine`/`formatSubmitted` remain available. `normalizeChoices`, `NormalizedChoice`, `calculateScrollOffset`, and `CURSOR_CHAR` are removed from the root exports.
  - `multiselect` starts on the first default choice, matching `multifilter`. `multifilter` toggles the highlighted item when duplicates share label and value, and preserves its initial cursor when the first default value is `undefined`.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

### Patch Changes

- Updated dependencies [[`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce)]:
  - @crustjs/style@0.3.0

## 0.1.0

### Minor Changes

- 67f815a: # Standard Schema support on `input()` / `password()` validate slot

  The `validate` option on `input()` and `password()` is now polymorphic. In addition to the existing function shape — `(value: string) => true | string | Promise<true | string>` — you can pass any [Standard Schema v1](https://standardschema.dev/) object directly (Zod 4, Valibot, Effect Schema's `Schema.standardSchemaV1(...)`, ArkType, …).

  When a schema is supplied, the prompt:
  1. Parses the raw input on submit by `await`ing `schema['~standard'].validate(submitValue)` (so async schemas like Zod's `refine(async ...)` are supported).
  2. Renders the **first** issue's `message` inline on rejection, falling back to `"Validation failed"` when the issue message is empty.
  3. Resolves to the schema's **transformed output** type on success — no second-pass parse step.
  4. Routes `initial` and (for `input()`) non-TTY `default` through the schema as well, so the `Promise<Output>` type contract holds across every short-circuit path. A short-circuit value the schema rejects throws an `Error`.

  ```ts
  import { input } from "@crustjs/prompts";
  import { z } from "zod";

  const port = await input({
  	message: "Port?",
  	validate: z.coerce.number().int().min(1),
  });
  //    ^? number
  ```

  This is a fully additive change for function-validator consumers: existing function-shape `validate` calls see no behavior change. `InputOptions` and `PasswordOptions` pick up an extra type parameter (`InputOptions<Output = string>`) which defaults to `string` and is inferred from the shape of `validate` via function overloads.

  The package gains `@standard-schema/spec` as a regular dependency for the spec types only; the runtime discriminator that branches on the `~standard` property is local code. No schema library is bundled — `zod` is a devDependency for tests only.

- 3421dbf: Unified validator contract: throw on fail, void on success.

  Every hand-rolled function validator across the workspace now follows the
  **same rule**: return `void` (or `Promise<void>`) when the value is valid;
  **throw an `Error`** to reject. The thrown error's `message` is what the
  caller surfaces (rendered inline by prompts, captured as the issue text by
  store).

  This unifies what was previously two contracts:

  | Surface                                                | Before                                                 | After                                             |
  | ------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------- |
  | `@crustjs/prompts` `input()` / `password()` `validate` | `(v) => true \| string \| Promise<…>`                  | `(v) => void \| Promise<void>`, throws on failure |
  | `@crustjs/store` `FieldDef.validate`                   | `(v) => void \| Promise<void>` (already throw-on-fail) | unchanged                                         |

  ### `@crustjs/prompts` (major) — breaking change

  `ValidateFn<T>` is now `(value: T) => void | Promise<void>`. Throw to
  reject. The `ValidateResult` type alias is removed (there is no return
  value).

  ```ts
  // Before
  input({
  	message: "Email?",
  	validate: (v) => v.includes("@") || "Must contain @",
  });

  // After
  input({
  	message: "Email?",
  	validate: (v) => {
  		if (!v.includes("@")) throw new Error("Must contain @");
  	},
  });
  ```

  Inline error rendering is unchanged — prompts catches the thrown `Error`
  and renders `err.message` below the prompt, identical to how schema issues
  are rendered.

  A runtime **fail-fast guard** is added: if a `validate` function returns
  any value other than `undefined`, prompts throws a `TypeError` naming the
  unexpected return type. This catches the common migration mistake of
  leaving a `return true || "..."` expression in place.

  Schema-driven validation (`validate: zSchema`) is unchanged.

  ### `@crustjs/store` (patch)

  Same fail-fast guard added to `FieldDef.validate`: returning any value
  other than `undefined` now throws a `TypeError`. The throw-on-fail
  contract has always been the documented one — the guard prevents the
  silent-success bug that came from older docs incorrectly suggesting a
  `{ ok, value } | { ok, issues }` return shape.

  Existing throw-based custom validators are unaffected.

### Patch Changes

- Updated dependencies [075490b]
- Updated dependencies [075490b]
- Updated dependencies [82f5ad6]
  - @crustjs/style@0.2.0
  - @crustjs/progress@0.0.4

## 0.0.13

### Patch Changes

- 7ca5e5f: Add a dedicated `multifilter()` prompt for fuzzy multi-selection and keep `filter()` focused on single-value search selection by removing the overlapping `multiple: true` mode.

  Clean up the prompt docs, examples, demo script, and public exports so the list-style APIs are presented consistently as `select` / `multiselect` and `filter` / `multifilter`.

- Updated dependencies [df08a3a]
- Updated dependencies [df08a3a]
- Updated dependencies [67a9f25]
  - @crustjs/style@0.1.0
  - @crustjs/progress@0.0.3

## 0.0.12

### Patch Changes

- 23fae62: add multiple option to filter prompt

## 0.0.11

### Patch Changes

- 341f3b1: Add a new `@crustjs/progress` package and move the canonical `spinner()` implementation there.

  `@crustjs/prompts` now temporarily re-exports `spinner` and related types as deprecated compatibility exports, with removal planned for `v0.1.0`.

  Update internal consumers and docs to use `@crustjs/progress` as the new home for spinner-based progress UI.

- Updated dependencies [341f3b1]
  - @crustjs/progress@0.0.2

## 0.0.10

### Patch Changes

- Updated dependencies [9b57c50]
  - @crustjs/style@0.0.6

## 0.0.9

### Patch Changes

- 6dea64c: Handle Ctrl+C prompt cancellations more gracefully. Prompt rendering now moves to a fresh line on cancel, and `Crust.execute()` treats `CancelledError` as a silent user abort with exit code `130` instead of printing `Error: Prompt was cancelled.`.
- 819bad7: Support non-interactive environments in `spinner`. When stderr is not a TTY (CI, piped output), the spinner skips all animation and ANSI escape codes — only the final success (`✓`) or error (`✗`) line is printed. `updateMessage()` calls silently update the message used in the final line.
- Updated dependencies [944f852]
  - @crustjs/style@0.0.5

## 0.0.8

### Patch Changes

- f704195: Return `default` value in non-TTY environments instead of throwing `NonInteractiveError`. Add `isTTY()` utility. Add `default` option to `filter` prompt.

## 0.0.7

### Patch Changes

- 81608ea: Add `SpinnerController` with `updateMessage()` for changing the spinner message mid-task. The task callback now receives a controller object, enabling multi-step progress feedback. Success/error indicators display the latest message. Fully backward compatible — existing tasks that ignore the controller work unchanged.

## 0.0.6

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- b17db37: Improve input prompt UX: `default` value is now shown as placeholder text when `placeholder` is not explicitly set, reducing API redundancy. When both are provided, `placeholder` is used visually and the default hint `(value)` still appears.

  Updated `create-crust` to collect all prompts before executing file operations, preventing partial scaffolding on mid-prompt cancellation. The project directory prompt now uses `default: "my-cli"` so users can press Enter to accept it.

- Updated dependencies [a1f233e]
  - @crustjs/style@0.0.4

## 0.0.5

### Patch Changes

- 695854e: Update prompt prefix symbols for a cleaner aesthetic: active prefix `▸` → `┃`, submitted prefix `✔` → `✓`, and add shared `PREFIX_ERROR` (`✗`). Spinner now uses shared symbol constants instead of hardcoded values.

## 0.0.4

### Patch Changes

- 967d2bf: Change active prompt prefix from ○ to ▸ to avoid visual confusion with confirm's unselected radio button
- e44d1c6: Add sensible default messages when `message` is omitted: input ("Enter a value"), password ("Enter a password"), confirm ("Are you sure?"), select ("Pick an option"), multiselect ("Pick one or more"), filter ("Search and select")
- 21298c8: Make `message` optional for input, password, confirm, select, multiselect, and filter prompts. When omitted, prompts render cleanly on a single line without orphaned prefixes or "undefined" in output.

## 0.0.3

### Patch Changes

- 1b77051: Fix rendering corruption when pasting long text into prompts by accounting for physical terminal line wrapping and debouncing renders during rapid input

## 0.0.2

### Patch Changes

- f76fd1c: Extract duplicated UI symbol constants into shared `core/symbols.ts` module and unify `CURSOR_INDICATOR` naming across prompts
- 89f3828: Fix race condition in keypress handling that caused pasted text to lose all but the last character

## 0.0.1

### Patch Changes

- 974f38c: Add `@crustjs/prompts` — interactive terminal prompts for the Crust CLI ecosystem.

  Includes seven prompt types: `input`, `password`, `confirm`, `select`, `multiselect`, `filter`, and `spinner`. Features a customizable three-layer theme system (default, global, per-prompt), fuzzy matching for filter prompts, and a low-level `runPrompt` API for building custom prompts.

  All prompt UI renders to stderr. Every prompt accepts an `initial` option to skip interactivity in CI or scripted environments. Only one prompt can be active at a time — concurrent calls are rejected with a clear error. Shared text-editing logic (`handleTextEdit`) is extracted for reuse in custom prompts.

- Updated dependencies [6d666b3]
  - @crustjs/style@0.0.3
