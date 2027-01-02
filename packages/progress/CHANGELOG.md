# @crustjs/progress

## 0.4.4

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0

## 0.4.3

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.
- Updated dependencies [[`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db)]:
  - @crustjs/format@0.1.1
  - @crustjs/style@0.7.1

## 0.4.2

### Patch Changes

- Updated dependencies [[`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/utils@0.6.0

## 0.4.1

### Patch Changes

- [#948](https://github.com/chenxin-yan/crust/pull/948) [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Compose styles left to right with `pipe`. Replace `style.bold.red` with `pipe(red, bold)` to preserve nesting. `createStyle({ output })` now returns a composer: use `paint(red)` or `paint(red, bold)` instead of methods. The `style` singleton, `createPlainStyle`, instance and chain types, and raw ANSI pairs are removed.
  
  Use `fg(color)(text)`, `bg(color)(text)` and `link(url, options)(text)`. Stored pipes follow stdout and the environment at call time. Configured composers bind built-in styles, including nested pipes, to settings captured at creation.

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b)]:
  - @crustjs/style@0.7.0
  - @crustjs/format@0.1.0

## 0.4.0

### Minor Changes

- [#882](https://github.com/chenxin-yan/crust/pull/882) [`0dd84f0`](https://github.com/chenxin-yan/crust/commit/0dd84f0c9e5a6e7e9092aaa8d6862ea249528255) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `spinner()`, `progress()` and `progressGroup()` take the stream they draw on as `output`, as `@crustjs/style` and `@crustjs/prompts` do, instead of `sink`. Rename the key: `spinner({ message, sink })` becomes `spinner({ message, output })`. TypeScript reports a literal `sink` key, but an old `sink` key in an options object built elsewhere is ignored without an error, so the indicator falls back to its default stream: the ambient `withTerminalIO()` output, else standard error.

### Patch Changes

- [#783](https://github.com/chenxin-yan/crust/pull/783) [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A bundle that uses `spinner()`, `progress()` or `progressGroup()` but not the exported `defaultTheme` no longer keeps it: about 100 B gzip smaller.

- [#778](https://github.com/chenxin-yan/crust/pull/778) [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.
  
  `canPrompt()` without injected streams now asks file descriptors 0 and 2 as well as `process.stdin` and `process.stderr`, and reports a terminal only when both checks do. Replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, therefore no longer makes it report a terminal when either descriptor is redirected; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/style@0.6.0

## 0.3.0

### Minor Changes

- [#711](https://github.com/chenxin-yan/crust/pull/711) [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `progressGroup()` for several determinate indicators at once. `group.add({ total, message })` returns the same handle as `progress()`; on a terminal each running indicator gets its own rows, redrawn together, and a finished one prints its final line above them, so concurrent indicators no longer overwrite one row. A message with line breaks keeps every line, one row each. Without a terminal, each indicator prints one line when it stops. The group takes `spinner`, `theme`, `sigint`, `sink`, and `signal` like `spinner()`.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#711](https://github.com/chenxin-yan/crust/pull/711) [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A spinner or progress message with a tab is cut to fit the terminal's row. The tab was counted as no columns, so a tabbed message could wrap and leave a stale copy on every redraw.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/style@0.5.0

## 0.2.1

### Patch Changes

- [#655](https://github.com/chenxin-yan/crust/pull/655) [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts, spinners, progress indicators, and `runSteps()` now honor cancellation, and spinner frames no longer stick to log lines.
  
  - Inside a Crust command they follow the invocation's `signal` without passing it. `TerminalIO` (and `withTerminalIO()`) gains a `signal`, so `input({ message }, { signal })` also works. Spinners and progress indicators take a `signal` option, and so does `runSteps()`.
  - **Behavior change:** a `SIGTERM`, a Ctrl-C delivered as a signal, or an aborted `execute({ signal })` cancels a waiting prompt. The prompt shows the cursor again, turns raw mode off, and rejects with `signal.reason`. It no longer hangs, and the terminal is no longer left raw with the cursor hidden.
  - **Behavior change:** `runSteps()` sends `SIGTERM` to the running step's child on abort. Once it exits, it rejects with `signal.reason` and skips the remaining steps. A child still running 5 seconds later gets `SIGKILL`, so a step that ignores `SIGTERM` cannot hang the command. On Windows the child's whole process tree ends at once. Ctrl-C and `SIGTERM` no longer finish the step and exit `0`, and no longer print `exited with code null`.
  - **Behavior change:** inside a Crust command, a spinner or progress indicator's default `sigint: "exit"` handler leaves Ctrl-C to Crust. When the signal aborts, the indicator stops with `✗` and its current message, unless your own `stop()` in the same turn renders its final line, such as `bar.stop("error", "Cancelled")` in a `finally`. The frame no longer freezes, and your final line is no longer dropped. Under any other `SIGINT` listener the indicator stops the same way a turn after the signal and leaves ending the process to that listener. A `SIGINT` the process inherited as ignored stays ignored.
  - An action's default `stdout()`/`stderr()` line now erases a live spinner or progress frame first and redraws it below the line. Lines like `⠙ Running build (0/5)pkg-a: built` no longer appear.
  - `updateNotifier()` stops its registry check as soon as Ctrl-C or `SIGTERM` cancels the run, instead of waiting up to `timeoutMs`.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/utils@0.3.1
  - @crustjs/style@0.4.1

## 0.2.0

### Minor Changes

- [#592](https://github.com/chenxin-yan/crust/pull/592) [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Spinners and progress indicators without a `sink` or ambient terminal output now write standard error through the same writer as `@crustjs/core`'s default `stderr`, so inside a Command Action they stay in order with the action's `stderr()` lines and restore the cursor even when the process exits right away. Their default colors now follow only their own output, so creating a spinner no longer touches `process.stdout`, and `@crustjs/style` no longer reads `process.stdout` when `overrides.isTTY` is given.
  
  **Behavior change:** on macOS and Linux the default output is written synchronously to file descriptor 2, so replacing `process.stderr.write` no longer captures it. Pass a `sink` or use `withTerminalIO()` to capture spinner output.

- [#567](https://github.com/chenxin-yan/crust/pull/567) [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `ProgressSink` is renamed to `TerminalOutput`, the same type `@crustjs/prompts` exports, and the `withProgressSink(sink, fn)` alias is removed; use `withTerminalIO({ output: sink }, fn)`.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#515](https://github.com/chenxin-yan/crust/pull/515) [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `spinner({ task })` accepts a synchronous `task` (it returns `T | Promise<T>`) and is typed `Promise<T>`. Previously a stored options object with a synchronous task resolved to the `SpinnerHandle` overload while the call actually returned a promise; the handle overload now requires `task` to be absent.
  
  Also fixes:
  
  - A spinner or progress frame wider than the terminal no longer adds a line on every frame: the animated frame (symbol, message, count, and theme text) is cut to one row with `…` and at its first line break (`progress()` keeps its count when it fits), and the final line prints the full message. Redraws still erase only the spinner's row, so lines the task logs to the same terminal stay on screen.
  - `process.exit()` while an interactive spinner is running restores the cursor when the sink writes synchronously.
  - A theme or sink that throws while drawing the first frame no longer leaves the cursor hidden or an `exit` listener behind.

- [#513](https://github.com/chenxin-yan/crust/pull/513) [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Decide default theme colors from the stream a prompt or spinner writes to instead of stdout. Prompts and spinners on a terminal stderr are now colored when stdout is piped, and redirected stderr no longer receives ANSI escapes when stdout is a terminal. `NO_COLOR` and `FORCE_COLOR` apply as before; theme functions you pass are unchanged.

- [#589](https://github.com/chenxin-yan/crust/pull/589) [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `createPlainStyle()`: plain style functions (`bold`, `red`, …) with fixed settings. It takes the same options as `createStyle()` and gives the same output, without chaining, `open`/`close`, or `fg`/`bg`, so importing it does not bundle the chain engine. Pass `overrides: { isTTY }` to decide color for a stream other than stdout. Its return type, `PlainStyle`, is exported.
  
  The default themes of `@crustjs/prompts` and `@crustjs/progress` use it to decide color from their own output stream, so apps that use prompts or spinners no longer bundle the chain engine. Output is unchanged.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468), [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d), [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0
  - @crustjs/style@0.4.0

## 0.1.5

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.
- Updated dependencies [[`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14)]:
  - @crustjs/style@0.3.6

## 0.1.4

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/style@0.3.5
  - @crustjs/utils@0.2.1

## 0.1.3

### Patch Changes

- [#463](https://github.com/chenxin-yan/crust/pull/463) [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Restore the terminal cursor when final spinner rendering or output throws
- Updated dependencies [[`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/utils@0.2.0
  - @crustjs/style@0.3.4

## 0.1.2

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/utils@0.1.0

## 0.1.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.
- Updated dependencies [[`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d)]:
  - @crustjs/style@0.3.1

## 0.1.0

### Minor Changes

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: imperative progress indicators and injectable output.
  
  - `spinner()` without `task` returns a `SpinnerHandle` with `start()`, `updateMessage()`, and `stop(outcome?, message?)`. `stop("error")` renders the failure line without throwing; stopping before starting still renders a final line. New `progress({ total, message })` returns a `ProgressHandle` with `advance(amount?, message?)`, rendering `(current/total)`. Task-mode spinners still pass `updateMessage` to the callback.
  - Interactive indicators restore the cursor on SIGINT and re-raise the signal instead of calling `process.exit(130)`. If the host retains a SIGINT listener, termination is left to it. Pass `sigint: false` to install no handler and perform your own cleanup.
  - `spinner`/`progress` accept a per-call `sink`: `ProgressSink` is writable-compatible (`{ write, isTTY?, columns? }`). `withTerminalIO(io, fn)` shares ambient output with prompts; `withProgressSink(sink, fn)` is an output-only alias. Resolution is per-call sink → ambient output → `process.stderr`; non-TTY output receives final lines only.
  - Global theme APIs `setTheme`, `getTheme`, and `createTheme` are removed; pass `theme` per call over `defaultTheme`. `SpinnerController` is removed; the task callback takes `Pick<SpinnerHandle, "updateMessage">`.
  - New public types: `SpinnerHandle`, `SpinnerHandleOptions`, `SpinnerOutcome`, `SpinnerSigintPolicy`, `ProgressHandle`, `ProgressOptions`, `ProgressSink`, and `TerminalIO`.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

### Patch Changes

- Updated dependencies [[`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce)]:
  - @crustjs/style@0.3.0

## 0.0.4

### Patch Changes

- Updated dependencies [075490b]
- Updated dependencies [075490b]
- Updated dependencies [82f5ad6]
  - @crustjs/style@0.2.0

## 0.0.3

### Patch Changes

- Updated dependencies [df08a3a]
- Updated dependencies [df08a3a]
- Updated dependencies [67a9f25]
  - @crustjs/style@0.1.0

## 0.0.2

### Patch Changes

- 341f3b1: Add a new `@crustjs/progress` package and move the canonical `spinner()` implementation there.

  `@crustjs/prompts` now temporarily re-exports `spinner` and related types as deprecated compatibility exports, with removal planned for `v0.1.0`.

  Update internal consumers and docs to use `@crustjs/progress` as the new home for spinner-based progress UI.
