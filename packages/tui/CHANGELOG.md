# @crustjs/tui

## 0.3.1

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0

## 0.3.0

### Minor Changes

- [#1061](https://github.com/chenxin-yan/crust/pull/1061) [`567f3b5`](https://github.com/chenxin-yan/crust/commit/567f3b5f5a4276b98e39a96aab2acdb93f72105b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Run Vercel TUI apps on Node.js 24+ with `runTui` from `@crustjs/tui/vercel`. Install `tui` alongside `@crustjs/tui`. The adapter restores the terminal on normal quit, Ctrl+C and cancellation, and rejects noninteractive invocations before mounting.
  
  **Breaking:** Move OpenTUI imports from `@crustjs/tui` to `@crustjs/tui/opentui`. The package root no longer exports a renderer. Both renderers are optional peers, so install `@opentui/core` explicitly for Bun.

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.

## 0.2.0

### Minor Changes

- [#998](https://github.com/chenxin-yan/crust/pull/998) [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `--json` no longer asks questions, even on a terminal. Supply required arguments and flags, and pass `--yes` explicitly when a command requires confirmation. Missing required input produces a JSON validation error on stderr and exits 2 before the action runs.
  
  Renderers can set `interactive: false` to disallow prompts. `canPrompt()` respects this restriction, including in nested terminal scopes. Ask questions after renderer selection, not in `setup`. Programmatic `run()` never prompts. In a non-interactive scope, `runTui()` rejects with `NonInteractiveError` before opening the full-screen UI.

### Patch Changes

- Updated dependencies [[`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/utils@0.6.0

## 0.1.2

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.

## 0.1.1

### Patch Changes

- [#783](https://github.com/chenxin-yan/crust/pull/783) [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Importing only `NonInteractiveError` no longer bundles OpenTUI: `runTui()` now loads `@opentui/core` when it runs, after its TTY and signal checks.

## 0.1.0

### Minor Changes

- [#768](https://github.com/chenxin-yan/crust/pull/768) [`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.
  
  - `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
  - An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.
  
  **Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on a `COMMAND_NOT_FOUND` `CrustError`: the constructor hides it on the details it is given. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.
  
  **Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.
  
  **Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.
  
  `@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.

- [#711](https://github.com/chenxin-yan/crust/pull/711) [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `runTui(mount, { signal })` closes the app when `signal` aborts: it destroys the renderer, waits for the terminal to be restored, and rejects with the signal's reason. An already aborted signal rejects before a renderer is created. Pass the action's `signal` so the TUI closes when the invocation is cancelled, for example by `SIGTERM`.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#708](https://github.com/chenxin-yan/crust/pull/708) [`eee5648`](https://github.com/chenxin-yan/crust/commit/eee5648ebd33769c091dad20813ce51a05495b6a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Require `@opentui/core` ^0.9.0. OpenTUI 0.9 always uses its native input parser and removes the `experimental_nativeInput` and `stdinParserMaxBufferBytes` renderer options, removes the `h()`/`Box()`/`Text()` composition API, and replaces Markdown's `renderNode` with `renderBlock`; see the [0.9.0 release notes](https://github.com/anomalyco/opentui/releases/tag/v0.9.0). `runTui()` behaves as before.

## 0.0.8

### Patch Changes

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.

## 0.0.7

### Patch Changes

- [#502](https://github.com/chenxin-yan/crust/pull/502) [`bc7a51a`](https://github.com/chenxin-yan/crust/commit/bc7a51af63866846f93cc345ccf8a5f04686ec59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Require `@opentui/core` ^0.8.0. OpenTUI 0.7 and 0.8 change APIs for custom renderables and ScrollBox parts and remove the `nativeSceneWorkBudget` renderer option; see the [0.7.0](https://github.com/anomalyco/opentui/releases/tag/v0.7.0) and [0.8.0](https://github.com/anomalyco/opentui/releases/tag/v0.8.0) release notes. `runTui()` behaves as before.

## 0.0.6

### Patch Changes

- [#495](https://github.com/chenxin-yan/crust/pull/495) [`e7bc8a6`](https://github.com/chenxin-yan/crust/commit/e7bc8a649ca55af285a7859c8e560e7248682111) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Require `@opentui/core` ^0.6.6. OpenTUI 0.6 removed some renderer APIs, including the `useThread` option of `CliRendererConfig`; see its [0.6.0 release notes](https://github.com/anomalyco/opentui/releases/tag/v0.6.0).
  
  `runTui()` now resolves after the renderer has restored the terminal, so output written right after it no longer lands on the alternate screen. It rejects with the stream's error when the output fails, and Ctrl+C with a Latin key whose base code is C (such as Ctrl+J on Dvorak) no longer rejects with `AbortError`, matching OpenTUI 0.6.

## 0.0.5

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.

## 0.0.4

### Patch Changes

- [`3b9245a`](https://github.com/chenxin-yan/crust/commit/3b9245a765fd48ef0625c22d1991b7cd6a91dc45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update MCP SDK and the supported Effect RC and OpenTUI dependency versions.

## 0.0.3

### Patch Changes

- [#463](https://github.com/chenxin-yan/crust/pull/463) [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject with AbortError when Ctrl+C arrives with an uppercase base code on non-Latin keyboard layouts, matching OpenTUI exitOnCtrlC.

## 0.0.2

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

## 0.0.1

### Patch Changes

- [#364](https://github.com/chenxin-yan/crust/pull/364) [`05d7e3e`](https://github.com/chenxin-yan/crust/commit/05d7e3e7f79fa1aea722f5dafaf4958886418105) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add a Bun-only OpenTUI adapter with TTY gating, renderer lifecycle management, framework-agnostic mounting, and Ctrl+C cancellation compatible with Crust exit code 130.
