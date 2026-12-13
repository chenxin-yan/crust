# @crustjs/plugins

## 0.8.1

### Patch Changes

- [#910](https://github.com/chenxin-yan/crust/pull/910) [`f14d772`](https://github.com/chenxin-yan/crust/commit/f14d772d62bb0b79dd6878d2e05b593d366e0b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking change in a patch release:** Core now ignores the return value of `.defaults()` hooks, so it silently skips stored defaults supplied by older versions of `@crustjs/config`. Older prompt and JSON input hooks can throw when they call removed context methods. Upgrade `@crustjs/config` and `@crustjs/extensions` alongside Core and migrate custom hooks, or pin Core to `0.8.0` until you can.
  
  Import `bindInput(ctx, input)` and `bindText(ctx, input, options?)` from `@crustjs/core` instead of calling methods on the hook context. Keep `.defaults()` in the chain and call `bindDefaults(ctx, values)` inside the hook instead of returning values. Extensions that only observe or render a command no longer pull in structured input binding.

- [#903](https://github.com/chenxin-yan/crust/pull/903) [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let bundlers drop unused Extension and Context factories. Built CLIs skip definition checks already made at build time and freezing of internal prepared nodes, while still copying the caller's argument and flag definitions.

- [#904](https://github.com/chenxin-yan/crust/pull/904) [`99c2286`](https://github.com/chenxin-yan/crust/commit/99c2286f72fdb5d8b44c45d1b6e8cb419cf46eb2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Defer work in built-in Extensions:
  
  - Skip unnecessary setup in `json()` and `noColor()`, and check `updateNotifier()` suppression before reading `rootCommand`.
  - Lazily import `completerAt` inside `__complete` in `@crustjs/completion`.
  - Load the `@crustjs/skills` subcommand handlers and repair logic on demand. Ordinary commands skip repair when the packaged skills directory is missing.

- [#925](https://github.com/chenxin-yan/crust/pull/925) [`6fda98b`](https://github.com/chenxin-yan/crust/commit/6fda98b4046d0954e06bc5b9caab3d2aef05b932) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Validated Bun runtime packages without bundler plugins use a compact catalog of the commands visible at build time. With `search()`, move any `crust.include` assets under `search/` to another directory and update their `artifactPath()` calls. Upgrade Core alongside Extensions. Other targets and unrelated apps still search the live tree.
- Updated dependencies [[`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357), [`7b2f4f4`](https://github.com/chenxin-yan/crust/commit/7b2f4f466af97401c0bc89744635e456d348b15f), [`86ef5b8`](https://github.com/chenxin-yan/crust/commit/86ef5b839023bb9d2116bef50eddfc8856525bb4), [`0e2dd7f`](https://github.com/chenxin-yan/crust/commit/0e2dd7f7825e7836c1503d59c985ed17078bbc91)]:
  - @crustjs/utils@0.5.1
  - @crustjs/style@0.6.1

## 0.8.0

### Minor Changes

- [#867](https://github.com/chenxin-yan/crust/pull/867) [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `renderHelp` takes `output`, the stream the text is for, and wraps to its `columns` unless `columns` is given: `renderHelp(command, path, { output: process.stderr })`.

- [#876](https://github.com/chenxin-yan/crust/pull/876) [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `didYouMean()` takes no options and prints nothing: it adds `Did you mean "…"?` to an unknown command's or flag's error message, which then prints as Core's `Error:` line (`Error: Unknown command "deply". Did you mean "deploy"?`), or as JSON under `--json`. The `Available commands: …` line is gone; the error's `details.available` still lists them. `DidYouMeanOptions` is no longer exported.
  
  To print the help of the command an unknown word was given to, replace `didYouMean({ mode: "help" })` with `didYouMean()` and `help({ onUnknownCommand: true })`. That help now goes to stderr, styled for stderr, after the error line and a blank line, not to stdout.
  
  `json()` now prints every failure under `--json` through its renderer, whatever the `.extend()` order: `--json --help --bogus` prints the JSON error with `help()` listed before or after `json()`, and the JSON error replaces what another Extension's `onError` hook would print. `noColor()` applies a typed `--color` or `--no-color` to a failure that ends the run before its setup, such as an unknown command, whatever the `.extend()` order. On such a failure, `help()`, `json()` and `noColor()` read their flags from the command line as Core parsed it: `-h` in a cluster of known short flags counts, and a flag typed as a passthrough argument does not.

- [#789](https://github.com/chenxin-yan/crust/pull/789) [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten Extension-owned definition keys and add inline Standard Schema validation for `prompts()`:
  
  - **`@crustjs/core`:**
    - `.owns({ args?, flags?, commands? })` scopes owned definition keys per surface, detects conflicting owners across Extensions (`duplicate-owner`) unless both opt into `shared: true`, and supports per-key validators (`invalid-owned-key`) that run from source and in `crust build` (stripped from built artifacts).
    - New `ValueFlagExtras` augmentation interface for keys valid only on value-taking flags (`boolean`, `count`, and `exclusive` flags reject them at compile time).
    - `ExtensionContext.bindText(input, { validate: true })` validates Standard Schemas on the supplied arguments and flags before committing them.
  - **`@crustjs/extensions/prompts`:** `prompts()` now validates Standard Schemas inline during `input()` prompts so users can fix invalid answers immediately, and rejects `prompt` on unsupported definitions (`count`, `exclusive` groups/members, repeatable/variadic lists without `choices`) during definition checks.
  - **`@crustjs/completion`:** `complete` now augments `ValueFlagExtras` (rejected on `boolean`, `count`, and `exclusive` flags at compile time) and validates definitions via `.owns()`.
  - **`@crustjs/config` & `@crustjs/mcp`:** scope `config` to flags (`shared: true`) and `mcp` to commands.

- [#869](https://github.com/chenxin-yan/crust/pull/869) [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `prompts()` Extension moved from `@crustjs/prompts/extension` to `@crustjs/extensions/prompts`. Change the import, and install `@crustjs/extensions` if you used only Core and prompts. `@crustjs/prompts` no longer has a `@crustjs/core` peer.

### Patch Changes

- [#782](https://github.com/chenxin-yan/crust/pull/782) [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `didYouMean()` breaks ties between suggestions without `localeCompare`, so a mistyped command no longer loads ICU collation: about 69 M fewer instructions on Node. Ties now go to the name first in code-unit order, which differs from before wherever locale collation and code-unit order disagree, such as letter case, punctuation (`a-b` and `a_b`) and non-ASCII letters.

- [#782](https://github.com/chenxin-yan/crust/pull/782) [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `json()`, `jsonInput()`, `telemetry()` and `updateNotifier()` import `@crustjs/utils` statically, as `@crustjs/core` already does. Built CLIs get slightly smaller.

- [#791](https://github.com/chenxin-yan/crust/pull/791) [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--help` on a command with many subcommands starts faster: help lists each subcommand from its metadata instead of building a documentation entry for it. For 200 subcommands this is about 15% fewer instructions on Bun and 4% on Node. The output is unchanged.
  
  `@crustjs/core/tooling` exports `listedChildren(command)`: a command's listed children, each with its name, `meta`, and `.group()` heading, in listing order, read without building a lazily defined child. A `buildCommandDocumentation()` entry now documents its `children` the first time they are read, so a renderer that never reads them never builds a child.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Under `json()`'s `--json`, the text a command that declares `.output()` printed with `stdout()` is dropped before its result is written, so when writing the result fails, such as on a closed pipe, that text no longer goes to stderr with the error. The result replaces the text whether or not it reached stdout. When a command fails, its error JSON starts a line of its own after held text that does not end with a newline, instead of joining that text's last line.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `--llms` index labels a `count` flag `(count, multiple)`, as help, man pages and skills already mark it as given more than once.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated skill files keep a command, command alias, argument or flag name that contains backticks inside its code span, and so does the `--llms` index for the command usages, arguments and flags it lists: the span is fenced with more backticks than the name holds, so `` a`b `` reads as one name instead of breaking the Markdown. `@crustjs/utils/markdown` exports the helper, `markdownCodeSpan()`, and `markdownFlagSpellings()`, which writes a documented flag's spellings as code spans.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A documentation section takes `literal: true` when its body is preformatted lines, such as commands to copy. Help prints it line by line as every section; a man page shows it as a literal display (`.Bd -literal -offset indent`), and generated skills and `--llms` as a fenced code block whose fence is longer than any run of backticks in the body, so no renderer reflows the lines or reads `# …` as a heading. A merged section is literal when any part is. `completion()`'s `Setup` section is literal and no longer limited to help, so man pages, skills and `--llms` show the line to add for each shell too. `@crustjs/utils/markdown` exports `markdownCodeBlock()`. A man page also reads a CRLF line ending in a body as one line break, where the CR used to become a space at the end of the line.

- [#853](https://github.com/chenxin-yan/crust/pull/853) [`ca400e1`](https://github.com/chenxin-yan/crust/commit/ca400e1465c81290830160da6b2b4ee534712329) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createStore` takes its lock as a value, and a store without one is bundled without the locking code: a one-field store costs about 12 KB minified instead of 22 KB.
  
  - **Breaking:** `update()` and `patch()` exist only on a store with a lock. Import `fileLock` and pass `lock: fileLock()` to keep them, with the cross-process lock, the mutation queue, `{ signal }` and unknown-key preservation every store had before. A store without a lock has `read`, `safeRead`, `write` and `reset`: it replaces or removes its whole file atomically, writes only its declared keys, and of two writers the last wins.
  - **Breaking:** `strict: true` and `lockTimeout` are now `lock: strictLock({ timeoutMs })`, with the same locking guarantees. `pruneUnknown` is accepted only with a lock.
  - New `safeRead()` on every store reports `{ status: "missing" }`, `{ status: "valid", config }` or `{ status: "invalid", error }` instead of throwing, so a caller can tell a file that is absent from one that is wrong. A link to nothing is `invalid`, not `missing`.
  - New `required: true` on a core field: a file without the field is invalid, mutations reject leaving it out, and its type has no `undefined`.
  - New `store.filePath`, the file's absolute path.
  
  `telemetry()` keeps its saved preference in such a store instead of its own file code. A key it does not know beside a valid `telemetry` value is now ignored instead of making the file unreadable. `@crustjs/config` and the update notifier no longer carry the strict lock, about 6 KB minified less; the update notifier's cache takes no lock at all.

- [#787](https://github.com/chenxin-yan/crust/pull/787) [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `updateNotifier()` recognizes the package manager from an executable path with an extension, such as `bun.exe`, `pnpm.cmd`, `pnpm.cjs` or `yarn.js`, when `npm_config_user_agent` is unset. These used to fall back to npm.

- [#787](https://github.com/chenxin-yan/crust/pull/787) [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `updateNotifier()` styles its notice for stderr, where it is written: the notice keeps its colors when stdout is piped (`my-cli | jq`) and stderr is a terminal.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `jsonErrorDetails` from `@crustjs/utils/json` is now `errorDetails`, exported from `@crustjs/core`, and the registered symbol it names is `Symbol.for("crustjs.error.details")` instead of `Symbol.for("crustjs.json.errorDetails")`. Import `errorDetails` from `@crustjs/core` instead, or set the new symbol, on an error whose details `json()` should print; an error that sets the old symbol prints without them. `json()` reads, and `@crustjs/openapi`'s `ApiResponseError` sets, the new key.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`373a8b9`](https://github.com/chenxin-yan/crust/commit/373a8b9c713ca7e39962e9f890b74b6ecfe544fa), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67), [`f924470`](https://github.com/chenxin-yan/crust/commit/f92447078c50f03404a56c6e06395835468fdfc7), [`761cb4e`](https://github.com/chenxin-yan/crust/commit/761cb4e0b704186b743cfab411d1cc8d0b19ac59), [`ca400e1`](https://github.com/chenxin-yan/crust/commit/ca400e1465c81290830160da6b2b4ee534712329), [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23), [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67), [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67), [`f924470`](https://github.com/chenxin-yan/crust/commit/f92447078c50f03404a56c6e06395835468fdfc7), [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67), [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23), [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23), [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/core@0.8.0
  - @crustjs/prompts@0.5.0
  - @crustjs/store@0.7.0
  - @crustjs/style@0.6.0

## 0.7.0

### Minor Changes

- [#768](https://github.com/chenxin-yan/crust/pull/768) [`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.
  
  - `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
  - An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.
  
  **Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on a `COMMAND_NOT_FOUND` `CrustError`: the constructor hides it on the details it is given. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.
  
  **Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.
  
  **Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.
  
  `@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.

- [#724](https://github.com/chenxin-yan/crust/pull/724) [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Booleans, numbers, and environment variables follow common CLI conventions, and flags gain `type: "integer"`, `type: "count"`, and `min`/`max`. See [Arguments and flags](https://crustjs.com/docs/guide/arguments-and-flags#aliases-and-negation). **Breaking:** `--no-<name>` exists only when a flag asks for it, `noNegate` is removed, `type: "number"` is stricter, boolean text is strict, and `env` takes a name or a list of names instead of `{ name, delimiter }`.
  
  - Negation is opt-in. A boolean flag accepts `--no-<name>` and `--no-<alias>` only with `default: true` or the new `negatable: true`; for any other flag it is a `PARSE` error. Help, man pages, completion, and generated skills list the negations only for `default: true` flags. `noNegate` is removed; `negatable` on a non-boolean is a compile error. `noColor()` declares `--color` negatable, so `--no-color` works as before; so do `create-crust`'s `--no-install`, `--no-git`, and `--no-overwrite`, `crust build --no-bytecode`, and `--no-<name>` on an OpenAPI boolean parameter, which sends `false`.
  - A boolean still takes no value, as in GNU tools, clap, and Node.js `util.parseArgs`; the error now says what to write: `Flag "--rm" does not take a value; write --rm, or leave it out`.
  - `type: "number"` reads only a finite decimal (`-1.5`, `2e3`): `0x10`, `Infinity`, `1_000`, and padded text such as `" 7 "` are `PARSE` errors, as is a non-finite number in typed `run()` input.
  - New `type: "integer"`: digits with an optional leading minus, typed `number`. New `min` and `max` on `number` and `integer` flags, arguments, and config settings: inclusive bounds checked on argv, environment, typed `run()`, and config file values, not on the `default`. `commandInputSchema()` and the config file schema publish them as `minimum` and `maximum`.
  - New `type: "count"` for flags: `-vvv` is `3` and an omitted flag is `0`, typed `number`. It takes no value, negation, `default`, `required`, `multiple`, or `env`.
  - Boolean text, from an environment variable or a positional argument, is `true`, `1`, `yes`, or `on`, or `false`, `0`, `no`, or `off`, in any letter case. Any other text is a `PARSE` error naming the variable (`Expected a boolean (true, false, 1, 0, yes, no, on, off) for --frozen (from $FROZEN).`) instead of `false`. An empty boolean variable counts as unset, in `@crustjs/env` too.
  - `env` on a flag or setting is a variable name or a list of names, where the first one that is set wins: `env: "ACME_ORG"`, `env: ["CPNPM_REGISTRY", "npm_config_registry"]`. The `{ name, delimiter }` object is removed; the flag's own `delimiter` now also splits the variable's text. `FlagSnapshot.env` and `DocumentationFlag.env` hold the name or list, help shows `[env: A, B]`, and `FlagSnapshot.noNegate` is removed.
  - `nextSteps()` skips a step that gives `false` to a boolean flag that is not negatable but has an `env` binding or is `required`, since the printed command would leave the flag to that variable or fail without it.
  - `defineEnv()` rejects a key a variable definition does not have, such as `noNegate` or a misspelling, at compile time; it was accepted and ignored.
  - `@crustjs/utils/primitive`: `coerceBooleanString()` is replaced by `tryCoerceBoolean()`, which reads the words above and returns `undefined` for any other text.
  
  ```ts
  new Crust("serve").flags({
    port: { type: "integer", min: 1, max: 65535, default: 3000, env: ["SERVE_PORT", "PORT"] },
    verbose: { type: "count", short: "v" },
    cache: { type: "boolean", default: true }, // --no-cache
    color: { type: "boolean", negatable: true }, // --color, --no-color
  });
  ```

- [#725](https://github.com/chenxin-yan/crust/pull/725) [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Flags can be hidden, deprecated, grouped as mutually exclusive, and made to need another flag, and `integer` and `number` flags take a negative number as the next word. See [Arguments and flags](https://crustjs.com/docs/guide/arguments-and-flags#one-of-several-flags). **Breaking:** `FlagDef` gains `type: "exclusive"`, `UsageSegment` gains `kind: "exclusive"`, and `RunInputValue` gains the group's `{ flag, value }`, so code that switches over them needs a case.
  
  - New `type: "exclusive"` flag groups: one entry whose `flags` are the members, each a single-value flag with its own spellings, and optional `required: true`. The value is `{ flag, value }` for the member given, or `{ flag }` for a boolean member; typed `run()`, `--input`, and MCP take the same shape. Two members, or none when required, is a usage error (exit status 2), and sources are compared level by level: the command line, then the environment. Usage shows the group as `(--org-id <string> | --all)`; help, man pages, completion, and skills list the members. Member names share the flag namespace, checked like other collisions when the CLI runs from source or in `crust build`.
  - New `requires: ["json"]` on a flag: given without the named flags of the same record, the invocation is a usage error (`Flag "--jq" requires "--json"`). Names are type-checked.
  - New `hidden: true` on flags: parsed as usual, and left out of help, man pages, completion, skills, search, and command input schemas.
  - New `deprecated: "message"` on flags and in command config: given on the command line, it prints `Warning: flag "--name" is deprecated. message` (or `command "app db"`) on stderr once, and help, man pages, skills, and the schema index append `[deprecated: message]`. Command input schemas mark such a flag `deprecated: true`, and an MCP tool's description carries the command's marker. `CommandDocumentation` and `DocumentationFlag` gain `deprecated`, `DocumentationFlag` gains `group`, and `FlagSnapshot` gains `hidden`, `deprecated`, and the group's `flags`. `formatDescription()` takes the deprecation message as a sixth argument.
  - `integer` and `number` flags take a negative number as the next word (`head -n -5`); other value-taking flags still refuse a word that starts with `-` and say to write `--flag=<value>`.
  - A short flag keeps the `=` of an attached value (`-d=` is `=`), as POSIX tools do. When such a value is rejected, the error says what to write: `Invalid value for --template. Expected one of: vue, react. Write -t vue or --template=vue.` `-D=1` on a boolean short now says `Flag "-D" does not take a value.` instead of `Unknown flag "-="`.
  - `@crustjs/env` rejects `deprecated`, `requires`, and `type: "exclusive"` at compile time, as argv-only vocabulary. `@crustjs/config` settings take `hidden` and `deprecated`.
  
  ```ts
  new Crust("deploy").flags({
    scope: {
      type: "exclusive",
      required: true,
      flags: { "org-id": { type: "string", env: "DEPLOY_ORG_ID" }, all: { type: "boolean" } },
    },
    jq: { type: "string", requires: ["json"] },
    json: { type: "boolean" },
    "kernel-memory": { type: "string", hidden: true, deprecated: "Use --memory instead." },
  });
  ```

- [#723](https://github.com/chenxin-yan/crust/pull/723) [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - One property says how a list argument collects its words: `variadic: true | "afterDoubleDash" | "passthrough"`. Wrapper commands such as `docker run <image> <command...>` now take the other program's words as typed, without `--`. See [Wrapper commands](https://crustjs.com/docs/guide/arguments-and-flags#wrapper-commands). **Breaking:** `afterDoubleDash: true` is replaced by `variadic: "afterDoubleDash"`, `rawArgs` and `raw` are removed, and a word no argument takes is a usage error after `--` too.
  
  - `variadic: "passthrough"`: the command reads flags only before its first positional. From there on every word is kept as typed, flags and a later `--` included, so `run --rm alpine ls -la --color` gives `command` the words `ls -la --color`. A `--` before the first positional still ends flags. Help shows `[options]` before every argument, and shell completion offers no flags after the first positional and completes every later word as the argument it fills. Bash and fish completion also treat a lone `-` (stdin) as a positional, as Core does.
  - `variadic: "afterDoubleDash"` replaces `afterDoubleDash: true` and takes every word after `--`. The single-word form (`afterDoubleDash: true` without `variadic`) is gone.
  - Words after `--` fill arguments like any other positional values, and a word no argument takes is `Unexpected positional argument` (`VALIDATION`, exit 2): `app ps -- anything` fails instead of running `ps`. A list of words after `--` too long to spread as call arguments (about 135,000 words on Node) no longer overflows the call stack.
  - `rawArgs` is removed from the action and Extension contexts and from `ParsedCommandArgv`, and `ParseResult.rawArgs` with it; `excessArgs` now holds the leftover words on both sides of `--`. `raw` is removed from typed `run()` input, `bindInput()`, `sources`, `--input`, `commandInputSchema()`, `parseCommandInput()`, and MCP tool inputs; `RAW_INPUT_PROPERTY` is no longer exported from `@crustjs/core/tooling`, and `raw` is an ordinary argument or flag name. Declare a `"passthrough"` or `"afterDoubleDash"` argument for words meant for another program.
  - The argument-list rules are TypeScript errors only: an `"afterDoubleDash"` or `"passthrough"` argument must be last (`FIX_LAST_ARGUMENT_POSITION`); a `variadic: true` argument must be last or directly before a final `"afterDoubleDash"` one (`FIX_VARIADIC_POSITION`); and, new, a required argument cannot follow an optional one (`FIX_REQUIRED_AFTER_OPTIONAL`), which could never be left out. `ArgSnapshot.afterDoubleDash` and `DocumentationArg.afterDoubleDash` are removed; `variadic` carries the mode. The new `VariadicMode` type is exported.
  - `@crustjs/openapi`: the `reserved-input-name` lint rule is removed, since `raw` is no longer reserved.
  
  ```ts
  new Crust("run")
    .flags({ rm: { type: "boolean" } })
    .args(
      { name: "image", type: "string", required: true },
      { name: "command", type: "string", variadic: "passthrough" },
    )
    .action(({ args, stdout }) => stdout(`${args.image}: ${args.command.join(" ")}`));
  // run --rm alpine ls -la --color  →  alpine: ls -la --color
  ```

- [#730](https://github.com/chenxin-yan/crust/pull/730) [`325ed3d`](https://github.com/chenxin-yan/crust/commit/325ed3d8d6dfaa2a8d3319a6041aa4cf97c8c000) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `completion()`, `renderBashCompletion()`, `renderZshCompletion()`, and `renderFishCompletion()` move to the new package `@crustjs/completion`, which owns completion's `complete` definition key. Install it and replace `import { completion } from "@crustjs/extensions"` with `import { completion } from "@crustjs/completion"`. See [Completion](https://crustjs.com/docs/modules/completion).

- [#728](https://github.com/chenxin-yan/crust/pull/728) [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `help()` renders more and recovers from a mistyped flag. See [Help](https://crustjs.com/docs/modules/extensions/help).
  
  - `help({ command: true })` adds a `help [command...]` command: `app help db migrate` prints what `app db migrate --help` prints. Off by default.
  - Help wins over a mistyped flag: when the command line fails to parse and `-h` or `--help` is a word of its own before `--`, the routed command's help is printed instead of the error. The exit code stays `2`.
  - Help shows a command's `examples` right after the usage line and its own aliases; `.group()` headings in code order, then "Additional commands"; the command's own flags under "Options", then its flag groups, then the flags it does not declare under "Global options"; `<valueName>` after a value flag and `...` after a repeatable one; the choices, default, and requiredness a schema defines; and `[required]` after a required flag's description.
  - Descriptions wrap to the terminal width. `renderHelp(command, path?, { columns })` takes the width; the package exports its `RenderHelpOptions` type.
  - Section bodies drop their own ANSI styling when colors are off (`NO_COLOR`, `--no-color`).
  - The `--llms` index lists `examples`, a flag's `valueName`, and flags under "Flags", their group titles, and "Global flags".
  - **Breaking:** `--help` and the other recursive Extension flags move from "Options" to "Global options", and `--llms` lists them under "Global flags". Root-only ones such as `--version` and `--llms` stay with the root's own flags.

- [#729](https://github.com/chenxin-yan/crust/pull/729) [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--json` handles more of what a command returns or fails with.
  
  - An object property holding `undefined` is left out, as `JSON.stringify` leaves it out, instead of failing with "the command result is not JSON data". An optional field such as `z.string().optional()` no longer breaks `--json` depending on the data. MCP tool results and `nextSteps` json values follow the same rule, through `parseJsonValue()` in `@crustjs/utils/json`.
  - A value that is not JSON data is reported with where it sits: `--json: the command result is not JSON data (items[3].createdAt: Not a plain object).`
  - An argv syntax error, such as an unknown flag or a flag missing its value, is written to stderr as JSON when `--json` is its own word before any `--`, with Core's `details` (the flag's name and the reason). It printed Core's `Error:` line before. The exit code stays 2.
  - The `help` command of `help({ command: true })`, `completion <shell>`, and `@crustjs/mcp`'s `mcp config` return the text they print, so `--json` prints it once as a JSON string, where stdout used to be empty.

- [#746](https://github.com/chenxin-yan/crust/pull/746) [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `json()`, `help()`, and `didYouMean()` return the function that prints from `onError`. `didYouMean()` now puts its flag suggestion in the JSON error under `--json` whatever the `.extend()` order: `deploy --regoin eu --json` prints `Unknown flag "--regoin". Did you mean "--region"?` in the JSON also when `didYouMean()` is listed after `json()`.

- [#729](https://github.com/chenxin-yan/crust/pull/729) [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Smaller additions to the official Extensions.
  
  - `version(value, { short })` picks the short spelling of `--version`: `"v"` (the default), `"V"` for an application that uses `-v` for something else, or `false` for none.
  - `search({ command })` and `schema({ command })` rename their command, for an application that has its own `search` or `schema`. A literal name keeps the command tree typed.
  - `renderCommandIndex(root)` returns the Markdown `--llms` prints for a Command Snapshot, without running the app.
  - `didYouMean()` suggests a name only within two edits (cobra's cutoff; three edits made `zzz` suggest `add`) and never for an empty word. It also suggests a flag for an unknown long flag, such as `Unknown flag "--tempalte". Did you mean "--template"?`, by adding the suggestion to the error's message.
  - `updateNotifier({ latestVersion })` looks up the latest version with the application's own function instead of the npm registry, for a registry the user configured or a source that is not npm. It gets a signal that aborts after `timeoutMs` or on cancellation. `registryUrl` and `latestVersion` cannot be given together.
  - `nextSteps` takes plain text steps, printed as written: `next.add("pnpm install", "Install dependencies")`, or `{ command: "cd my-app" }` from `onError`.

- [#729](https://github.com/chenxin-yan/crust/pull/729) [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `confirm()` is renamed `confirmation()` and `input()` is renamed `jsonInput()`. `@crustjs/prompts` exports questions named `confirm()` and `input()`, so a file that needed both failed to compile with a duplicate identifier.
  
  - Replace `.extend(confirm())` with `.extend(confirmation())` and `.use(confirm)` with `.use(confirmation)`. The Context keeps its name, so actions still `await ctx.confirm`. Its Extension id is now `crust:confirmation`.
  - Replace `.extend(input())` with `.extend(jsonInput())`. The flag is still `--input`. Its Extension id is now `crust:json-input`.
  - `confirmation()` takes no options. Its `--yes` flag gains the short `-y`, so a command that uses it can no longer give `-y` to a flag of its own.
  
  See [Confirmation](https://crustjs.com/docs/modules/extensions/confirmation) and [JSON Input](https://crustjs.com/docs/modules/extensions/json-input).

- [#688](https://github.com/chenxin-yan/crust/pull/688) [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `search()` adds `search <task...>`, which prints the five visible commands that best match a task described in words, best first, and returns them as `{ command, description?, hasAction }[]` (`SearchMatch`). It declares `.output()`, so with `json()` `--json` prints only the array; no match prints a line and returns `[]` with exit code 0. Group and Extension commands are included, hidden commands are not. A "Find a command" section on the root command points `--help` and `--llms` at it.

- [#687](https://github.com/chenxin-yan/crust/pull/687) [`4110194`](https://github.com/chenxin-yan/crust/commit/4110194d4602bf6cf457cb4fa0a52f5fee87d3b6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New `telemetry({ env, enabled, send, command? })` Extension: after each invocation it passes one event, `{ command, outcome, durationMs, ci }`, to your `send`. `command` is the command path (`["acme", "deploy"]`), never argument or flag values; `outcome` is `completed`, `failed`, or `handled`. The Extension has no transport of its own and no default mode: your `send` delivers the event, and `enabled` is `"opt-in"` or `"opt-out"`. Only invocations that call `send` wait for it, at most 1 second, when its `signal` aborts with a `TimeoutError`: pass it to your request so it does not keep the process alive. Its failures are ignored. A failure while routing or parsing argv (an unknown command or flag) happens before setup and sends nothing; validation after a command is selected reports `failed`.
  
  It adds a `telemetry` command (rename it with `command`): bare or `status` shows whether events are sent and which setting decides, and `enable` / `disable` save the user's preference in `telemetry.json` in the CLI's config directory, written atomically, and created readable by its owner only on Linux and macOS (on Windows it inherits the config directory's access rules). Each returns the state as data (`{ sending, decidedBy, saved?, default }`), printed by `--json` under `json()`. The command's own invocations never send an event. A save that fails exits with code 1 and names the variable to use instead. The first setting that decides wins: `DO_NOT_TRACK` set to anything but empty or `0` turns it off; then the `env` variable (`0` or `false` off, any other non-empty value on; unset or empty decides nothing) for the runs where it is set, without changing what is saved; then the saved preference; then `enabled`. So under `"opt-out"`, a non-empty variable such as `ACME_TELEMETRY=1` also sends for that run after the user ran `telemetry disable`. A saved file that cannot be read or holds anything but `{"telemetry":"on"}` or `{"telemetry":"off"}` sends nothing when neither variable decides; `enable` or `disable` rewrites it. The file is read only when the command runs or neither variable decides.

- [#755](https://github.com/chenxin-yan/crust/pull/755) [`fdfa9c2`](https://github.com/chenxin-yan/crust/commit/fdfa9c216421fab3e9cc7397ef335c86101c7b76) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighter type contracts in the stock Extensions. Some code that compiled before no longer does.
  
  - `NextStep`'s `command` is an `AnyCommandDefinition` from `@crustjs/core` instead of `CommandDefinition<any, any, any, any>`. It has a `string` `name` and no `.as()`, so code that calls `.as()` on a step's command, or reads its name as a literal type, stops compiling. The `nextSteps` Context's `add(definition, input)` still types `input` from the definition. `add()` also takes a definition typed `AnyCommandDefinition`, but without input, since it has no shape to check input against.
  - `telemetry({ command })` with a non-literal `string` name returns an `Extension` whose command list is `ReadonlyArray<AnyCommandDefinition>` instead of `ReadonlyArray<CommandDefinition<any, any, any, any>>`, so assigning it to a variable annotated with the old list type stops compiling. `schema({ command })` and `search({ command })` with a non-literal name change the same way. A literal or omitted `command` is unaffected.
  - `CommandSchema`'s `output` is a `Readonly<JsonObject>` (from `@crustjs/utils/json`), the type of the snapshot's `outputSchema` it copies, instead of `Readonly<Record<string, unknown>>`. Code that builds a `CommandSchema` with an `output` that is not typed as JSON stops compiling.

- [#764](https://github.com/chenxin-yan/crust/pull/764) [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--help` starts faster, and is styled and wrapped for the stream it is written to.
  
  - `help()` styles its output for the invocation's `stdout` instead of `process.stdout`: `--help`, the `help` command, and the help `didYouMean({ mode: "help" })` prints. Help captured through `execute({ io })` or `captureExecute()` is plain unless that stream reports a terminal or `FORCE_COLOR` or `--color` forces colors. `renderHelp()` names no stream and still follows `process.stdout`.
  - On a narrow terminal, a description with fewer than 16 columns left beside its label goes on the lines below the label. Descriptions used to wrap to at least 20 columns however little room was left. Text still breaks only at spaces, so a label or a word wider than the terminal overflows it.
  - Outside Windows, Core no longer loads `node:tty`, and `node:net` with it, to learn that a pipe or a file is not a terminal, nor on Linux for `/dev/null`: one `fstat` answers it. This runs whenever something reads `stdout.isTTY` or `stdout.columns`, as help does.
  - A built CLI no longer bundles the chainable `style` object for help, `@crustjs/style` builds its Unicode property patterns the first time it measures a string that is not printable ASCII, and a parent's help lists children that have only metadata in one pass.
  
  **Behavior change:** the styling a description, an example, or a section body carries now follows the rules of help's own styling, from `help()` and from `renderHelp()`. On a terminal with `NO_COLOR` or `--no-color`, their colors go and their bold, underline, and hyperlinks stay; a description's own colors used to stay, and a section body used to lose everything. Where no ANSI goes (a pipe or file, `TERM=dumb`, `FORCE_COLOR=0`), help prints none; a description's or an example's styling used to stay.

### Patch Changes

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

- [#720](https://github.com/chenxin-yan/crust/pull/720) [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The action's `stdout` and `stderr` can write raw text and bytes and say whether they are a terminal, and a new `stdin` reads input that Ctrl+C can cancel. Context setups and Extension hooks receive the same streams. See the new [Terminal I/O](https://crustjs.com/docs/guide/terminal-io) guide. **Breaking:** the `execute({ io })` streams, the `run()` output callbacks, and a Renderer's `text` and `diag` receive each write as it was made, newline included.
  
  - `stdout(text)` and `stderr(text)` still write a line. `stdout.write(chunk)` writes text or a `Uint8Array` as it is, adding no newline, so `ls -0`-style output, binary data, and partial lines no longer need a private writer. A failed `stdout.write()` throws like `stdout()`: a closed reader cancels the run with exit code 141, and any other write error fails it with exit code 1.
  - `stdout.isTTY`, `stdout.columns`, `stderr.isTTY`, and `stderr.columns` describe the invocation's stream: the process's under `execute()`, never a terminal under `run()`, and what a test sets under `captureExecute()`. `columns` is `undefined` when the stream has no width, such as a pipe.
  - `stdin.text()` resolves to the rest of stdin, and `stdin.stream()` yields it chunk by chunk. Both stop with the invocation's cancellation, so the first Ctrl+C ends a run waiting on stdin. Each read continues where the last one stopped, and a read started while another is unfinished throws. `stdin.isTTY` says whether stdin is a terminal.
  - `execute({ io })` takes `stdout` and `stderr` objects with a `write(chunk)` method and optional `isTTY` and `columns`, such as a Node.js writable stream, instead of line callbacks, and a `stdin` async iterable. `run()`'s `stdout` and `stderr` callbacks receive each chunk as written: `stdout("a")` arrives as `"a\n"`. A Renderer's `text` and `diag` receive the same chunks; pass them on with `ctx.stdout.write`, not `ctx.stdout`. Core exports the `OutputStream`, `InputStream`, and `OutputSink` types.
  - `captureExecute(app, argv, options)` takes `stdin` (the text the action reads), `isTTY: true` (the streams report a terminal), and `columns` (its width, default 80). Without them, stdin is empty and nothing is a terminal. The unused `CaptureIO` type is removed.
  - `jsonInput()`'s `--input -` and `@crustjs/openapi`'s `--body -` read the invocation's `stdin`.
  - `updateNotifier()` checks whether the invocation's `stderr` is a terminal, where it writes its notice, instead of `process.stderr`; under `run()` it never checks.
  - `@crustjs/openapi`'s `api <path>` writes a body's bytes through `stdout.write()`, so an `execute({ io })` sink receives them as a pipe does, and `run()` and `captureExecute()` capture them decoded as UTF-8 instead of refusing a binary body, and decides whether stdout is a terminal from the invocation's `stdout`.
  
  ```ts
  await new Crust("upper")
  	.action(async ({ stdin, stdout }) => {
  		if (stdin.isTTY) throw new Error("Pipe text to stdin.");
  		stdout.write((await stdin.text()).toUpperCase());
  	})
  	.execute();
  ```

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/extensions` exports the `HelpOptions` and `HelpExtension` types, as it does each other Extension's options and factory types.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `json()` writes an error with an empty message as its `name`, as the `Error:` line without `--json` already does. An Effect `Data.TaggedError` without a `message` field printed `Error: NotFound` as text but `{"message":""}` under `--json`; it now prints `{"message":"NotFound"}`.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `schema [path...] --json` prints its JSON line once, on stdout. It also wrote the same line to stderr, because `json()` moves the text a command without `.output()` prints to stderr; the command now declares an `.output()`, as `help` and `completion` do.

- [#676](https://github.com/chenxin-yan/crust/pull/676) [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/terminal` exports `isCI(env = process.env)`, the rule `confirmation()` and `updateNotifier()` use: `CI` counts as set unless it is unset, empty, `0`, or `false` in any letter case. `@crustjs/extensions` now imports it instead of keeping its own copy; behavior is unchanged.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`a02319d`](https://github.com/chenxin-yan/crust/commit/a02319d5fcfe494e707e795da269816e13772bf2), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`440f7be`](https://github.com/chenxin-yan/crust/commit/440f7be6345346337b98bbc9971adc4ad35b1f66), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`a36c855`](https://github.com/chenxin-yan/crust/commit/a36c855a4448a0878928c67d64f2540f2148b39c), [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/prompts@0.4.0
  - @crustjs/core@0.7.0
  - @crustjs/store@0.6.0
  - @crustjs/style@0.5.0

## 0.6.1

### Patch Changes

- [#658](https://github.com/chenxin-yan/crust/pull/658) [`ea0d1a7`](https://github.com/chenxin-yan/crust/commit/ea0d1a725e0cd2164fb22213d53d0875aef028f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Arguments can take only the tokens after `--`. Set `afterDoubleDash: true` on the last argument (like clap's `Arg::last`) to write a task runner such as `run <task> [packages...] -- <extra...>`: `run build core -- --watch` sets `packages` to `["core"]` and `extra` to `["--watch"]`. The other arguments fill only from tokens before `--`, tokens after it that the argument doesn't take reach `rawArgs`, and a missing required one reports `Missing required argument "<extra>" (pass it after "--")`. Help, man pages, skills, and `--llms` show it as `[-- <extra>...]`. Typed `run()`, `--input`, and MCP take it by name. `nextSteps()` prints it after `--`. Only the last argument can set it, and the argument before it may be variadic; anything else is a TypeScript error and a `DEFINITION` error (`after-double-dash-position`).
  
  Without the option, `--` works as in 0.6.0 and as POSIX specifies: later tokens are never flags, still fill empty arguments in order (`seek -- -5` binds `-5`), and the rest reach `rawArgs`.
  
  Shell completion now follows the same rules: after `--` it offers no flags or subcommands, keeps completing argument slots, and offers an `afterDoubleDash` argument's values only there. As before, zsh completes arguments only for commands without subcommands.

- [#659](https://github.com/chenxin-yan/crust/pull/659) [`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - MCP tools and command input now match what a command actually receives.
  
  - Tool input schemas and `schema <cmd>` no longer list flags an Extension declares, such as `help`, `json`, `input`, `llms`, or `color`; Context-owned flags such as `confirm()`'s `yes` stay. `CommandSnapshot` and `FlagSnapshot` gain an `extension` field naming the Extension that contributed a command or flag. Sending such a key in a tool call or in `--input` JSON fails with `Flag "--json" is not command input: set it on the command line`, so `{"input": "-"}` can no longer read the MCP server's stdin and stall the session. An argument that shares an Extension flag's name, such as `<input>` next to `input()`, is now valid command input instead of an error.
  - MCP tool calls now apply flag `env` fallbacks: a flag the input omits reads its variable from the server's `process.env`, then its default, as on the command line, so an MCP client's `env` configuration reaches tool calls. Env-backed flags are optional in tool input schemas, with the variable named in their description.
  - `run()` now applies flag `env` fallbacks from `process.env`, like the command line, and gains an `env` option that replaces it: `app.run(path, input, { env: {} })` keeps results independent of the caller's shell, e.g. in tests. `execute()` gains the same `env` option. Env-backed flags are optional in typed `run()` input.
  - `mcpExtension()`, `createMcpServer()`, and `toolsFromSnapshot()` serve only the application's own commands. Extension commands such as `completion`, `schema`, `skills uninstall`, and `@crustjs/openapi`'s `api` become tools only when the new `include` option names them.
  - `readStdin()` from `@crustjs/utils/process` rejects with `stdin is in use by another reader` while another reader, such as the MCP stdio transport, consumes stdin.
  
  **Behavior change:** `run()` results now depend on `process.env` for flags with an `env` binding that the input omits, and an invalid value there fails the run; pass `{ env: {} }` to keep the 0.6.0 behavior. `--input` JSON that set `json` or `help` now fails; pass those flags on argv. MCP clients lose the Extension commands from their tool list unless `include` names them.

- [#660](https://github.com/chenxin-yan/crust/pull/660) [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `api` works with the `json()` Extension, binary bodies, and large OpenAPI documents.
  
  - **Behavior change:** under `--json`, `api` returns its data, so stdout carries JSON instead of the output moving to stderr. `api <path>` prints the parsed response body (text as a JSON string, nothing for an empty body), `api --list` an array of `{ method, path, operationId?, summary? }`, and `api --spec` the definition. `--paginate` streams one `{"type":"event","data":…}` line per page, then `{"type":"result"}`. A non-2xx response writes its body to stderr and its error JSON has `details` with the HTTP `status`; `json()` prints it for `@crustjs/openapi`'s `ApiResponseError`, and still prints only `message` for other non-Crust errors.
  - **Behavior change:** when stdout is a pipe or file, `api <path>` writes the response body as its exact bytes, like `gh api` and `curl`, so `api /export.zip > export.zip` works. It used to decode every body as UTF-8, which corrupted binary ones, and to end the output with exactly one newline; a text body now keeps its own ending, so one without a final newline no longer gains one. When stdout is a terminal, when output is captured as text (`run()`, `captureExecute()`), under `--json`, or on a `--paginate` page, a body prints as text as before, and one that is not valid UTF-8 fails the command instead of printing corrupted (`gh api` and `curl` also refuse to print binary to a terminal).
  - `api --spec` writes each `$ref` target once: one used once is inlined as before, and one used several times or recursively stays a `$ref` and is written once under a top-level `$refs` object. It used to inline every use, so output grew exponentially and `--spec` hung on large public specs such as Stripe's.
  - `api --spec <operationId>` includes the operation's `method` and `path`, and merges the path item's shared `parameters` into its own, so a path parameter declared on the path item, such as `{petId}`, is no longer missing. An `operationId` several operations share fails, naming them, instead of silently picking the first.
  - `-X` must be an HTTP method token. An empty value or one with spaces, such as `"DELETE "`, fails with a `PARSE` error before any request, and so does a method the runtime's `fetch()` would not send, naming what it would send: Bun's `fetch()` sends a method it does not know as `GET`. Methods are upper-cased as before.
  - `ApiResponseError` messages no longer include the request's query, where `-F` fields of a `GET` (such as a token) end up.

- [#655](https://github.com/chenxin-yan/crust/pull/655) [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts, spinners, progress indicators, and `runSteps()` now honor cancellation, and spinner frames no longer stick to log lines.
  
  - Inside a Crust command they follow the invocation's `signal` without passing it. `TerminalIO` (and `withTerminalIO()`) gains a `signal`, so `input({ message }, { signal })` also works. Spinners and progress indicators take a `signal` option, and so does `runSteps()`.
  - **Behavior change:** a `SIGTERM`, a Ctrl-C delivered as a signal, or an aborted `execute({ signal })` cancels a waiting prompt. The prompt shows the cursor again, turns raw mode off, and rejects with `signal.reason`. It no longer hangs, and the terminal is no longer left raw with the cursor hidden.
  - **Behavior change:** `runSteps()` sends `SIGTERM` to the running step's child on abort. Once it exits, it rejects with `signal.reason` and skips the remaining steps. A child still running 5 seconds later gets `SIGKILL`, so a step that ignores `SIGTERM` cannot hang the command. On Windows the child's whole process tree ends at once. Ctrl-C and `SIGTERM` no longer finish the step and exit `0`, and no longer print `exited with code null`.
  - **Behavior change:** inside a Crust command, a spinner or progress indicator's default `sigint: "exit"` handler leaves Ctrl-C to Crust. When the signal aborts, the indicator stops with `✗` and its current message, unless your own `stop()` in the same turn renders its final line, such as `bar.stop("error", "Cancelled")` in a `finally`. The frame no longer freezes, and your final line is no longer dropped. Under any other `SIGINT` listener the indicator stops the same way a turn after the signal and leaves ending the process to that listener. A `SIGINT` the process inherited as ignored stays ignored.
  - An action's default `stdout()`/`stderr()` line now erases a live spinner or progress frame first and redraws it below the line. Lines like `⠙ Running build (0/5)pkg-a: built` no longer appear.
  - `updateNotifier()` stops its registry check as soon as Ctrl-C or `SIGTERM` cancels the run, instead of waiting up to `timeoutMs`.

- [#663](https://github.com/chenxin-yan/crust/pull/663) [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute()` and `runInteractive()` return plain text on a developer's terminal and on CI alike, and `runInteractive()` can answer `confirm()` under `CI`.
  
  - `captureExecute()` and `runInteractive()` return plain `stdout` and `stderr` even when the test runner's stdout is a terminal or `FORCE_COLOR` is set, as runners such as Jest and `bun test --parallel` do for their workers on a color terminal: they strip ANSI escape sequences, like `@oclif/test` and `@inquirer/testing`. Pass `{ raw: true }` to keep them: `captureExecute(app, argv, { raw: true })`, `runInteractive(app, path, input, { raw: true })`.
  - `captureExecute()` and `runInteractive()` take an `env` option that replaces `process.env` for flags' `env` fallbacks, so a result need not depend on the developer's shell: `captureExecute(app, argv, { env: { API_TOKEN: "t" } })`, or `{ env: {} }` for none.
  - `confirm()` prompts on a terminal injected with `withTerminalIO()`, such as `runInteractive()`'s fake terminal, even when `CI` is set, so interactive confirm tests pass on GitHub Actions. A real terminal under `CI` still fails with `ConfirmationRequiredError`.
  - `runInteractive().done` resolves with the command's typed `run()` outcome: `result`, `stdout`, and `stderr` (without prompt frames). It still rejects with a failed outcome's error. `ShapeRunOutcome` is now exported from `@crustjs/core`.
  
  **Behavior change:** `captureExecute()` and `runInteractive()` strip escape codes unless `raw` is set.

- [#656](https://github.com/chenxin-yan/crust/pull/656) [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `schema <cmd> --json` and the MCP `schema` tool work again for commands whose `.output()` is a Zod schema. Command Snapshots now carry a plain JSON copy of each JSON Schema, so `outputSchema` no longer keeps the non-enumerable `~standard` key that Zod attaches and the JSON output check rejected.
  
  TypeScript now catches a definition that compiles but fails on every run: a schema whose input type cannot accept the value the parser hands it, such as `{ type: "string", schema: z.number() }`, is a compile error (`FIX_SCHEMA_INPUT`); write `z.coerce.number()` or a pipeline that starts from a string. A narrower input such as `z.enum([...])` still compiles. A helper that is generic over the schema itself, such as `<S extends StandardSchemaV1>(schema: S) => defineFlag({ type: "string", schema })`, no longer compiles, because the input type is not known there: type its parameter as `StandardSchemaV1<string | undefined, Out>` (from `@standard-schema/spec`), or as `StandardSchemaV1<unknown, Out>` to also take schemas whose input is `unknown`, such as a stored `z.coerce.number()`.
  
  Typed `run()` and `handle.run()` now type `onEvent`'s event like the outcome's `events`. Under `exactOptionalPropertyTypes`, optional fields that are often filled from optional flags accept an explicit `undefined`: prompt options such as `initial`, `default`, `placeholder`, and `theme`; typed `run()` arguments, flags, and `raw`; and `nextSteps` steps.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/utils@0.3.1
  - @crustjs/store@0.5.1
  - @crustjs/style@0.4.1
  - @crustjs/prompts@0.3.1

## 0.6.0

### Minor Changes

- [#553](https://github.com/chenxin-yan/crust/pull/553) [`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Listing commands no longer builds them. In `ctx.rootCommand`, `ctx.command`, and `COMMAND_NOT_FOUND` details, a child that has not been built exposes its `defineCommand()` metadata (`name`, `description`, `aliases`, `hidden`, `usage`) without running its recipe. Reading its `meta.sections`, `hasAction`, `args`, `flags`, or `subCommands` builds it. `help()` lists subcommands from that metadata, and an unknown command no longer builds the parent's whole subtree. Root `--help` on a 200-command CLI now runs no command recipes.
  
  **Behavior change:** a command whose recipe throws no longer breaks root help or unknown-command reporting. `cli --help` still lists it, and `cli typo` reports `Unknown command "typo"`, with a `didYouMean()` suggestion, instead of the unrelated recipe error. The broken command still fails when it is run or when `app.snapshot()`, `crust build`, or its own help reads it. On a child that has not been built, `meta.sections` is an accessor, so the key is present even when its value is `undefined`. `app.snapshot()` is unchanged: it builds and validates the full tree.

- [#519](https://github.com/chenxin-yan/crust/pull/519) [`29d07af`](https://github.com/chenxin-yan/crust/commit/29d07afabce709506fee35261bf035799de33abb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `completion()` and `skill()` no longer switch off type checking of the host's command tree. After `.extend(completion())` or `.extend(skill({}))`, `app.run()` and `runInteractive()` again reject misspelled command paths and flags, and the contributed command itself is typed (`completion`'s `<shell>` choices, the `skills` subcommands, flags, and default `skill` alias). A literal `command` option is kept as the contributed name; a `command` typed as `string`, or one that may be absent, leaves the tree unchecked, as before. A host command that already uses the contributed name is now reported at compile time, like other Extension command collisions.

- [#563](https://github.com/chenxin-yan/crust/pull/563) [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `completion()` now requires root `version` metadata at compile time, like `version()` and `updateNotifier()`, unless it is given a string `version` option. It already threw when a script was rendered without one. To migrate, pass `new Crust(name, { version })` or `completion({ version })`.

- [#606](https://github.com/chenxin-yan/crust/pull/606) [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `confirm()`, an Extension that provides the `confirm` Context and its `--yes` flag. A command that calls `.use(confirm)` awaits `ctx.confirm` for the function, then awaits it with the message before a destructive change: `--yes` resolves at once; on a terminal (stdin and stderr) outside CI (`CI` unset, empty, `0`, or `false` in any letter case) a yes/no prompt defaulting to No asks, and declining throws `Not confirmed: <message> Nothing was changed.`; anywhere else it throws the exported `ConfirmationRequiredError`, `Confirmation required: <message> Pass --yes to confirm.`. Ctrl-C at the prompt cancels the command (exit code 130). `@crustjs/prompts` loads only when a command asks.

- [#601](https://github.com/chenxin-yan/crust/pull/601) [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `input()`, an Extension with a recursive `--input` flag that accepts a command's arguments and flags as one JSON object keyed by their names (plus `raw` for passthrough values), the same shape MCP tools take. The value is inline JSON, `@path` to read a file, or `-` to read stdin (stdin something else already read to the end reads as empty). Arguments and flags given on argv win over the same keys; every other key replaces the environment value or default, converted as typed `run()` input. `--input` is bound in `setup`, so every `preRun` check sees its values whatever the `.extend()` order; it is also read when `--help` or another flag handler takes over. Invalid JSON, a non-object, an unreadable file, or a command whose argument and flag share a name (or one is named `raw`) fails with a `PARSE` error whose message starts with `--input:`; an invalid value, such as a bad URL, fails with the same `PARSE` error as argv. `input()` also adds a "JSON input" section to the root command's documentation (help, man page, and skills) describing this contract.

- [#610](https://github.com/chenxin-yan/crust/pull/610) [`47276ed`](https://github.com/chenxin-yan/crust/commit/47276eda8b9cd08c6a0717f4f443824a3027eba7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `json()` streams NDJSON for async generator actions: with `--json`, each yielded event prints to stdout as a `{"type":"event","data":…}` line as it is yielded, and the stream ends with exactly one `{"type":"result","data":…}` line or, when the command fails after the action started, one `{"type":"error","error":…}` line on stdout instead of the stderr error JSON. A cancelled invocation (exit code 130), or a failure another Extension's `onError` hook claims, ends the stream without that final line, so consumers should check the exit status. Ordinary actions keep the bare result line. The "JSON output" section `json()` adds to the root command's documentation describes this stream too.

- [#599](https://github.com/chenxin-yan/crust/pull/599) [`b31c7d9`](https://github.com/chenxin-yan/crust/commit/b31c7d9e2fbc0f3fc8cf162ed7d2339c6d0c800f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `json()`, an Extension with a recursive `--json` flag for machine-readable output. With `--json`, stdout carries only JSON: the Command Action's result is printed to stdout as one line of JSON (nothing for `undefined`), the action's and Contexts' `stderr()` lines go to stderr, and failures are written to stderr as JSON: a `CrustError`'s `toJSON()`, or `{ "message": … }` for any other error. A result JSON cannot represent exactly (BigInt, cycles, functions, class instances, `-0`) fails the command with exit code 1. Exit codes are otherwise unchanged. Text the action and Contexts print with `stdout()` moves to stderr as it's printed, except in a command that declares `.output()`: it returns data, so under `--json` its JSON result replaces that text, and the text is written to stderr only when the command returns nothing, fails, or is cancelled. Write progress and instructions that must appear while such a command runs, such as a login URL, with `stderr()` or a spinner. `json()` sets the invocation's renderer, so it can't be combined with another Extension that does. Unknown commands and argv syntax errors still use the default rendering, because they fail before `--json` is parsed. A failure another Extension's `onError` hook claims keeps that Extension's format. Cleanup that fails after a failure was already written (such as a Context whose disposal throws), or while a cancellation unwinds, is written to stderr as one `{"type":"cleanup","error":…}` line per failed cleanup, with the same error JSON, even for streaming commands, so stdout keeps exactly one final line. Under `run()`, failures are read from `outcome.error`. `json()` also adds a "JSON output" section to the root command's documentation (help, man page, and skills) describing this contract: "--json prints the command's result as JSON on stdout (NDJSON for streaming commands). Other output goes to stderr; commands that declare an output schema print only the JSON."

- [#608](https://github.com/chenxin-yan/crust/pull/608) [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `nextSteps()`, an Extension that suggests follow-up commands. It provides the `nextSteps` Context: a command declares it with `.use(nextSteps)`, and its action awaits `ctx.nextSteps` and calls `.add(definition, input?, description?)` on it with a command definition and input typed from that definition's arguments and flags. The `onError(error)` option returns recovery steps (`{ command: definition, input?, description? }`) for a failed invocation, matched by the application, e.g. with `instanceof`. After the invocation completes or fails, a plain-text `Next steps:` block is printed to stderr, recovery steps first, each rendered as a shell-quoted command line at the path the application added the definition. Steps whose definition the application does not add, or whose input does not match the command, are skipped with a note on stderr; printing never changes the exit code. Routing and argv syntax failures print no steps.

- [#603](https://github.com/chenxin-yan/crust/pull/603) [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `help()`, `version()`, and `noColor()` now behave the same in any `.extend()` order. `--help --version` prints help and `--version --help` prints the version, `deploy --preview --help` shows help even when another Extension handles `--preview`, and `--no-color` or `--color` applies to help output whether or not `noColor()` was registered first.

- [#611](https://github.com/chenxin-yan/crust/pull/611) [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `schema()` describes Standard Schema–backed args and flags in `input` by their schema's input JSON Schema when `run()` accepts that shape (for example `z.enum()` keeps its `enum`), and by their token type otherwise, through the updated `commandInputSchema()`.

- [#605](https://github.com/chenxin-yan/crust/pull/605) [`7ad4bc1`](https://github.com/chenxin-yan/crust/commit/7ad4bc144f31f524c8221c69d2750d745018f00d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `schema()`, an Extension for machine-readable command discovery. Its `schema [path...]` command prints one line of JSON for the command at `path` (the root when omitted): `input`, the flat JSON Schema of its arguments and flags from `commandInputSchema()`; and `output`, the JSON Schema of its `.output()` schema, omitted when there is none or it cannot be converted. Path segments may be aliases; an unknown one fails with a `COMMAND_NOT_FOUND` error naming the path. The command also returns the object as its `run()` result. A root-only `--llms` flag prints a compact Markdown index of every visible command with its usage, description, arguments, flags, and the documentation sections visible to `schema()`.

- [#534](https://github.com/chenxin-yan/crust/pull/534) [`e9c5af3`](https://github.com/chenxin-yan/crust/commit/e9c5af35ae43d934a30da9b88528df35e1e75f85) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Importing an Extension now loads only its registration; renderers, completion scripts, update checks, and typo suggestions load the first time they run, so a CLI that never prints help or completion never pays for `@crustjs/style` or the shell templates at startup.
  
  **Breaking:** `renderHelp`, `renderBashCompletion`, `renderZshCompletion`, and `renderFishCompletion` now return `Promise<string>`.
  
  ```diff
  - const text = renderHelp(await app.snapshot());
  + const text = await renderHelp(await app.snapshot());
  ```

- [#559](https://github.com/chenxin-yan/crust/pull/559) [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop runtime checks that only inputs bypassing the types could reach. Runtime checks now cover only values TypeScript can't see, such as names typed `string`, spread arrays, and `Record` definitions. Breaking only for callers that bypass the types (`as never`, `any`, or plain JavaScript):
  
  - `defineCommand()` without a recipe no longer throws a `DEFINITION` error (`missing-recipe`); the command fails with a `TypeError` when it is first built.
  - `version()` and `updateNotifier()` no longer throw when neither the call nor the root metadata supplies a version.
  
  `"missing-recipe"` is removed from `DefinitionErrorReason`.
  
  Runtime checks still reject a documentation section with both `only` and `except`, a flag `env` that is not `{ name: string, delimiter?: string }` (`invalid-env`), and a `delimiter` or `env.delimiter` on a flag without `multiple: true` (`delimiter-without-multiple`). Structural views can hide these properties from TypeScript without removing them at runtime.

- [#521](https://github.com/chenxin-yan/crust/pull/521) [`51f16e7`](https://github.com/chenxin-yan/crust/commit/51f16e725216e8c064408c97613cab91f6d6bf56) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `updateNotifier()` now skips the update check entirely (no cache read, network request, or notice) when `CI` is set (other than `0`/`false`), when `NO_UPDATE_NOTIFIER` is non-empty, or when `process.stderr` is not a TTY. Calling `updateNotifier()` without a string `currentVersion` now requires root `version` metadata at compile time, matching `version()`. Extension factories are marked `/* @__PURE__ */` so bundlers drop unused extensions, and `renderHelp()` no longer documents grandchildren it never prints.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#579](https://github.com/chenxin-yan/crust/pull/579) [`ff5b5d4`](https://github.com/chenxin-yan/crust/commit/ff5b5d4e02dd039875170c96734d5cad9485553d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Help shows what a value flag takes. `help()` prints the flag's type after its spellings, such as `-c, --count <number>`, and generated man pages add the matching argument (`-c, --count number`). Boolean flags are unchanged. Choices, defaults, and env variables still appear after the description. A label wider than its column now widens the column instead of pushing its description out of line.

- [#558](https://github.com/chenxin-yan/crust/pull/558) [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Start faster on Node. Core, Extensions, and utils load Node built-ins with `process.getBuiltinModule()` where they are used instead of static `node:*` imports, which made Node evaluate every lazy export of `node:fs` and `node:util` at startup. `node:stream`, which is expensive to load on Bun, now loads only for `run()` and for `execute()` with injected `io`.

- [#532](https://github.com/chenxin-yan/crust/pull/532) [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `packageManagerFromUserAgent` and `PackageManager` moved from `@crustjs/utils/process` to the new `@crustjs/utils/package-manager`, which does not load `child_process`, so `updateNotifier()` no longer pays for it at startup.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`d8f8062`](https://github.com/chenxin-yan/crust/commit/d8f8062ff67fb9ad31f8134b3ee59209325de75f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`1a688e6`](https://github.com/chenxin-yan/crust/commit/1a688e64357a522fbd9add9cd6054b102a517f11), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468), [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d), [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0
  - @crustjs/store@0.5.0
  - @crustjs/core@0.6.0
  - @crustjs/prompts@0.3.0
  - @crustjs/style@0.4.0

## 0.5.6

No changes in this release.

## 0.5.5

No changes in this release.

## 0.5.4

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `completion()` now validates the root command name with the installed command name rule shared with `crust build`, and its error states that rule (letters, digits, `.`, `_`, and `-`, starting with a letter or digit). Accepted names are unchanged.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Shell completion now reads every flag spelling from Core's documentation model. Bash and zsh offer `-P` for a one-character alias and route past its value (`mycli -P 9090 serve <Tab>` completes `serve`'s subcommands), and fish offers `-P` as a short option.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated completion scripts now name the configured `completion({ command })` subcommand in their "regenerate with" header.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Completion validation errors now quote the exact pattern enforced for choice values and identifiers, including the required alphanumeric first character.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `updateNotifier` now resolves `updateCommand` (including callbacks and package-manager detection) only when it shows an update notice.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Zsh completion now shows flag descriptions containing apostrophes (e.g. "Don't prompt") correctly instead of escaping them twice.
- Updated dependencies [[`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14)]:
  - @crustjs/store@0.4.4
  - @crustjs/style@0.3.6

## 0.5.3

### Patch Changes

- Updated dependencies [[`eca2876`](https://github.com/chenxin-yan/crust/commit/eca287680727e32da4b2770782342969398f7f09)]:
  - @crustjs/utils@0.2.2

## 0.5.2

### Patch Changes

- [#478](https://github.com/chenxin-yan/crust/pull/478) [`3696635`](https://github.com/chenxin-yan/crust/commit/36966358ad7a9c6b25dfdbef83bffc2a7c981e29) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `man({ name })` and `completion({ binName })` options, and the `name` option of `renderManPageMdoc()` and `writeManPage()`. Man pages and completion scripts now always use the root command name, which `crust build` already requires to match the installed command. To change the installed name, rename the root: `new Crust("my-tool")`.

- [#477](https://github.com/chenxin-yan/crust/pull/477) [`6323fac`](https://github.com/chenxin-yan/crust/commit/6323facd4c45ea7b478576006f013cf7797d4116) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `version()` without a value now throws a `DEFINITION` error on `--version` when the root has no `version` metadata, instead of printing `undefined`. TypeScript already rejects this setup; the runtime check covers builds that skip type-checking.

## 0.5.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/store@0.4.3
  - @crustjs/style@0.3.5
  - @crustjs/utils@0.2.1

## 0.5.0

### Patch Changes

- [#464](https://github.com/chenxin-yan/crust/pull/464) [`1a9004f`](https://github.com/chenxin-yan/crust/commit/1a9004f94c65380a750b1461f3f24a18f521644f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix fish completion routing when value-taking flags appear with separate values before subcommands or between positionals
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`fe08f18`](https://github.com/chenxin-yan/crust/commit/fe08f1887a7b36e68741102c0c7d0586b5a12a35), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0
  - @crustjs/utils@0.2.0
  - @crustjs/style@0.3.4
  - @crustjs/store@0.4.2

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [#438](https://github.com/chenxin-yan/crust/pull/438) [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `env: { name, delimiter? }` and `delimiter` to `FlagDef`. A flag with `env` reads the named environment variable when absent from argv (argv > env > `default`); the value goes through the same coercion, `choices`, `parse`, and schema path as an argv token and satisfies `required`. Flag-level `delimiter` splits string argv occurrences; `env.delimiter` independently splits environment text. Both require repeatable flags and drop empty segments, with no implicit separator inheritance. `FlagSnapshot`/`DocumentationFlag` carry the immutable environment binding and argv delimiter; help and generated man pages render `[env: NAME]` after the description and never the value. `formatDescription` accepts an optional trailing `env` argument. Structured `run()` input does not read the environment and is never split.

### Patch Changes

- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0

## 0.3.6

No changes in this release.

## 0.3.5

No changes in this release.

## 0.3.4

No changes in this release.

## 0.3.3

No changes in this release.

## 0.3.2

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7), [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/store@0.4.1
  - @crustjs/utils@0.1.0

## 0.3.1

### Patch Changes

- [#400](https://github.com/chenxin-yan/crust/pull/400) [`d5937f8`](https://github.com/chenxin-yan/crust/commit/d5937f843240e0244a542e5c294bcfc4f16574ff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `noColor`: overlapping programmatic runs with opposing `--color`/`--no-color` flags now fail fast in `preRun` instead of last-writer-wins on `process.env`.
- Updated dependencies [[`4350974`](https://github.com/chenxin-yan/crust/commit/4350974af6b81ce9f0db1e3951cdf8b7b0b43b3d)]:
  - @crustjs/style@0.3.3

## 0.3.0

### Minor Changes

- [#393](https://github.com/chenxin-yan/crust/pull/393) [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ### @crustjs/core
  
  **Breaking:** Extension build hooks return their files instead of writing them. `build(ctx)` now returns `BuildArtifacts = readonly BuildFile[]`, where `BuildFile` is `{ path, content }` with `path` relative to the build output directory and `content` a `string` or `Uint8Array`. Returning `void` is no longer allowed. Core validates every path, rejects a path that collides with one already produced in this or an earlier hook (equal paths compared case-insensitively, or a path nested under or above an existing file; the error names both spellings and the owning Extension), writes the files into the output directory, and records exactly the written paths; `BuildReport.extensions[].files` is always `readonly string[]` (the `"unknown"` marker is gone). `ExtensionBuildContext` no longer exposes `outDir`: hooks have no handle to write beside their returned files, which is what makes the report exact. A hook that drives an external tool should write to its own temporary directory and read the results back.
  
  Migration: replace `mkdir`/`writeFile` calls in a hook with returned entries, and drop `outDir` from the destructured context.
  
  ```ts
  // before
  async build({ snapshot, outDir }) {
    await mkdir(join(outDir, "acme"), { recursive: true });
    await writeFile(join(outDir, "acme", "manifest.json"), JSON.stringify(snapshot));
    return ["acme/manifest.json"];
  }
  // after
  build({ snapshot }) {
    return [{ path: "acme/manifest.json", content: JSON.stringify(snapshot) }];
  }
  ```
  
  ### @crustjs/crust
  
  `crust build` records each `bin` entry's Build Report under `build` in `.crust/manifest.json` (`build.<command>.extensions[].files`), so the manifest lists exactly which files every Extension produced. The field is absent under `--no-validate`, which skips the hooks. The build summary no longer prints `ran (artifacts not reported)`. Since hooks cannot produce symlinks anymore, multi-entry artifact merging no longer copies symlinks.
  
  ### @crustjs/man
  
  The `man()` build hook returns the rendered page instead of writing it. `writeManPage()` is unchanged as a standalone render-and-write helper.
  
  ### @crustjs/skills
  
  The `skill()` build hook returns rendered skill files instead of writing them. `writeSkills()` and `writeSkillsFromSnapshot()` are unchanged: they still replace the dedicated `skills` output directory.
  
  ### @crustjs/extensions
  
  The `completion()` build hook returns the three shell scripts instead of writing them. The runtime `completion <shell> --output-dir` command still writes all three files.

### Patch Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix generated shell completions: Bash `path` value completion now keeps filenames containing spaces or glob characters as single candidates (and asks readline to quote them), and Zsh helper functions use an injective `_<bin>__<segment>` encoding so distinct commands such as `foo-bar` and `foo_bar` no longer overwrite each other's completions. Regenerate saved completion scripts.
- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0
  - @crustjs/store@0.4.0
  - @crustjs/style@0.3.2

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.
- Updated dependencies [[`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d)]:
  - @crustjs/store@0.3.1
  - @crustjs/style@0.3.1

## 0.2.0

### Minor Changes

- [#345](https://github.com/chenxin-yan/crust/pull/345) [`6afef3d`](https://github.com/chenxin-yan/crust/commit/6afef3d3ca04bd941507298d074d1b54a775c54a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Official Extensions require a caret-compatible `@crustjs/core` peer (`^0.2.0` for this release), excluding older incompatible core APIs rather than accepting all 0.x versions.

- [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/extensions` replaces `@crustjs/plugins`. Import everything from the package root and register with `.extend()`: `helpPlugin` → `help`, `versionPlugin` → `version`, `completionPlugin` → `completion`, `didYouMeanPlugin` (and deprecated `autoCompletePlugin`) → `didYouMean`, `noColorPlugin` → `noColor`, `updateNotifierPlugin` → `updateNotifier`. Factories expose `.id` for section audiences.
  
  - `help()` lists every accepted spelling, including all long-alias negations (`-v, --verbose, --loud, --no-verbose, --no-loud`); `noNegate` flags show no negation.
  - `version(value?, options?)` defaults to root `version` metadata and prints `<name> v<version>`. `format: "plain"` prints the bare version; a `(version, context) => string` callback customizes the line.
  - `completion(options?)` defaults `binName` to the root name and `version` to root version metadata; missing versions fail with `DEFINITION`. `completion <shell> --output-dir <dir>` writes all three shells (`<bin>`, `_<bin>`, `<bin>.fish`); the `shells` option is removed. Its build hook writes the same files to `<outdir>/completions/`, staged by `crust build --package`. `renderBashCompletion`, `renderZshCompletion`, `renderFishCompletion`, and `CompletionRenderOptions` support custom pipelines.
  - `noColor()` scopes standard environment variables instead of only toggling `@crustjs/style`: `--color` sets `FORCE_COLOR=3` and clears `NO_COLOR`; `--no-color` sets `NO_COLOR=1` and clears `FORCE_COLOR`. Previous values are restored after execution, so child processes and other color-aware libraries comply.
  - `updateNotifier()` follows SemVer precedence, including prerelease-to-stable notifications. `currentVersion` defaults to root version metadata. Persistence is on by default through the runtime dependency `@crustjs/store`, in the platform state directory for `packageName`. Use `cache: false` to opt out, `cache: { intervalMs }` to tune checks, or `cache: { adapter }` for custom storage. Corrupt caches are treated as empty and repaired after a successful check.
  - Update notices are command-less unless `updateCommand` supplies a string, a `({ packageName, packageManager }) => string` callback, or `{ scope: "global" | "local" }`. Migrate positional callback arguments to that object; `updateDocsUrl` adds a documentation link. The separate `packageManager`/`installScope` options and `UpdateNotifierInstallScope` type are removed.
  - Option types are renamed: `CompletionPluginOptions` → `CompletionOptions`, `DidYouMeanPluginOptions`/`AutoCompletePluginOptions` → `DidYouMeanOptions`, and `UpdateNotifierPluginOptions` → `UpdateNotifierOptions`. New root type exports include `VersionOptions`, `UpdateCommandResolver`, and `UpdateNotifierState`.

- [#354](https://github.com/chenxin-yan/crust/pull/354) [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add curried, extension-owned root metadata requirements with defineExtension<"version">()(id, configOrFactory). Required keys refine hook and artifact snapshots and are checked by strict TypeScript when installing extensions. version() now requires guaranteed root version metadata unless an explicit string or lazy provider is supplied; remove its runtime missing-version error. Keep ordinary defineExtension calls unchanged and put scaffold versions in root metadata. Root metadata now rejects statically known extra keys on pretyped objects as well as fresh literals; generic wrappers must also establish that their metadata contains only root keys.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

### Patch Changes

- [#360](https://github.com/chenxin-yan/crust/pull/360) [`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attribute files returned by Extension build hooks to their Extension ids, transport the Build Report to `crust build`, and print a concise per-hook artifact summary before compilation.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Default `ExtensionFactory` dependency, provider, flag, and command parameters to closed contribution sets. Published factories can now omit empty trailing type arguments; explicitly use the broad upper-bound type for namespaces that must remain open.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatically validate observable constraints at authoring, preparation, deferred definition consumption, and invocation. Dynamic names and collections use the same APIs; spread collections into variadic builder methods. Consume deferred Extension factory/section results when produced and verify declared Context availability without constructing Contexts.
  
  Keep known invocation contracts strict: literal choices, required fields, supplied positional prefixes, nonempty required variadics, value kinds, and command paths retain compile-time checking. Fresh object literals reject typo keys alongside valid required fields; standard structural assignability still permits extra keys on predeclared objects. Schemas and custom parsers retain raw input contracts independently of their action output types.
  
  A bare `Crust` has an empty argument tuple. Prefer inferred authoring builders; `AnyCrust` is a completed-app inspection/invocation view with broad input and an unknown action result, not authoring authority. Dynamic/open shapes retain independently known fields, and uncertain unions retain conservative obligations. Broad string names work without wrappers; known-invalid union members remain rejected.
  
  Own normalized structural definition arrays without cloning JSON, URL, schema, callback, or Context-option payloads. Preserve Context/Extension defining data through structural copies, lazy setup, once-per-invocation resolution, replacement ordering, preRun/finish ordering, and cleanup. Keep static duplicate checks that protect earlier typed consumers; supported dynamic replacements retain last-write-wins. Supplied removed flag keys fail binding, but omitting a retired defaulted flag can still leave an earlier action observing undefined.
  
  Preserve TypeScript-owned metadata, dependency, and callback-value demands, including conditional/nested providers used by descendant hooks. Recipe-local duplicate Context checks use actual local providers rather than inherited/demanded names, allowing compatible local provisioning while rejecting incompatible values and repeated local providers. Preserve precise static Extension contributions and migrate configurable Completion/Skills callers to ordinary composition.
- Updated dependencies [[`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`38e7298`](https://github.com/chenxin-yan/crust/commit/38e7298954c60ec0a45dcfa830b515b2bc32ece0), [`59b8ec6`](https://github.com/chenxin-yan/crust/commit/59b8ec6ae3eae3da450d3297e375fee057296379), [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996), [`37a4ae1`](https://github.com/chenxin-yan/crust/commit/37a4ae15d7cc635406ad2f7643afaad6d7391e75), [`72b462e`](https://github.com/chenxin-yan/crust/commit/72b462e110c421ce453b7a2f81ef0e284f908607), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95)]:
  - @crustjs/core@0.2.0
  - @crustjs/store@0.3.0
  - @crustjs/style@0.3.0

## 0.1.2

### Patch Changes

- @crustjs/core@0.0.19

## 0.1.1

### Patch Changes

- c4d2b22: Completion templates now emit file completion for `type: "path"` flags and positional arguments (bash `compgen -f`, zsh `_files`, fish `__fish_complete_path`). File completion is explicitly suppressed for `type: "url"` and `type: "json"` flags/arguments — the existing string fallback used to offer filenames for any value-taking string flag, which is semantically wrong for URLs and JSON literals.
- Updated dependencies [0dc69b1]
- Updated dependencies [d08439a]
- Updated dependencies [c4d2b22]
- Updated dependencies [c4d2b22]
  - @crustjs/core@0.0.18

## 0.1.0

### Minor Changes

- 8779692: Add `completionPlugin` for shell tab-completion.

  The new plugin registers a `completion <shell>` subcommand on the root command
  that emits a self-contained tab-completion script for **bash**, **zsh**, or
  **fish**. The strategy is **pure-static**: the plugin walks the live command
  tree at run time and prints a fully-baked script. There are no runtime
  callbacks, no hidden `__complete` subcommand, and no shell-out on TAB — the
  generated script is the artifact users install into their shell.

  ```ts
  import { Crust } from "@crustjs/core";
  import { completionPlugin } from "@crustjs/plugins";

  new Crust("my-cli")
    .use(completionPlugin({ version: "1.0.0" }))
    .command("build", (cmd) =>
      cmd
        .flags({
          target: { type: "string", choices: ["browser", "bun", "node"] },
        })
        .run(() => {})
    )
    .run(() => {});
  ```

  ```sh
  # Print to stdout — pipe into the shell's auto-discovery directory.
  my-cli completion bash > ~/.local/share/bash-completion/completions/my-cli

  # Or generate every supported shell at packaging time.
  my-cli completion bash --output-dir completions/
  # → completions/my-cli, completions/_my-cli, completions/my-cli.fish
  ```

  Highlights:

  - **All three shells from one walk.** The bash template ships a Cobra-style
    init shim so it works on systems without the `bash-completion` package
    (macOS default bash, Alpine, NixOS without the package), handles the
    `--` end-of-options terminator, the `--name=value` form, and value-flag
    context. The zsh template uses `_arguments -C` with `->state` subcommand
    routing and emits description-rich menus, including positional choices
    and `_files` fallback for free-form string flags. The fish template
    emits declarative `complete -c` rules gated on a per-script ordered
    path predicate that walks `commandline -opc` left-to-right — unlike
    fish's stock `__fish_seen_subcommand_from`, the predicate is order-
    sensitive, so nested commands that reuse names at different depths
    route correctly.
  - **Choices and aliases surface end-to-end.** Static enums declared via
    the `choices` field on `FlagDef`/`ArgDef` become value lists in the
    generated scripts (flags **and** the first positional arg, in all
    three shells). Command aliases (`meta.aliases`) are tab-completable
    and resolve to the canonical command's flags. Boolean toggles also
    surface their `--no-<name>` negation candidate (unless `noNegate: true`).
  - **Strict input validation.** Command names, flag names, flag aliases,
    short flags, arg names, and `binName` must match
    `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`. Choice values must match
    `/^[A-Za-z0-9][A-Za-z0-9_.+:@/-]*$/`. The plugin throws at `setup()`
    time with a clear error if any input falls outside this set, rather
    than silently mis-quote the generated script. Description text and the
    `version` string flow through per-shell escapes; control characters
    are scrubbed at the boundary so they cannot break out of comment lines.
    `binName` is additionally rejected if it contains path separators or
    `..`, and the `--output-dir` writer verifies that resolved paths stay
    inside the requested directory.
  - **`--output-dir` for distributors.** Writes all configured shells with
    the canonical filenames Homebrew, Nix, AUR, and Debian expect
    (`<bin>` for bash, `_<bin>` for zsh, `<bin>.fish` for fish) — no rename
    needed. Use the `shells` option to scope down.
  - **Drift is mitigated by versioned headers.** Each generated script's
    first line embeds the binary name and version, so users (and `diff`)
    spot stale completion files at a glance, with the regenerate command
    inline.

  Limitations (v1):

  - No dynamic value completion (per-flag/per-arg `complete?:` callbacks);
    intentionally deferred to a future minor bump. Adding them is
    non-breaking, so v1 ships pure-static today and grows into a hybrid later.
  - No PowerShell template (planned for v2).

- 8779692: Make the `choices`, `meta.aliases`, and `meta.hidden` contracts consistent
  across every consumer (help, did-you-mean, man, completion).

  A cross-consumer audit found three gaps:

  - `helpPlugin` rendered output omitted the `choices` list for both flags
    and positional args, so users could not discover valid values from
    `--help` without resorting to shell completion or source-reading.
  - `didYouMeanPlugin` and the `@crustjs/man` manpage generator both
    walked the command tree without filtering `meta.hidden: true`, so
    internal commands (e.g. `__complete`) leaked into typo suggestions,
    the "Available commands" fallback, and published man pages.
  - `@crustjs/man` omitted long flag aliases (`def.aliases`) and `choices`
    from the OPTIONS / ARGUMENTS sections, leaving the man page strictly
    less informative than `--help`.
  - The completion plugin's bash and fish templates only surfaced
    `choices` for the **first** positional argument; zsh respected every
    slot. Variadic-with-choices arguments and multi-positional commands
    silently fell through to file completion in bash/fish.

  Changes:

  - `helpPlugin` renders `[choices: a, b, c]` after the description for
    every flag and arg that declares a `choices` list, composed with
    `[default: ...]` when both are present.
  - `didYouMeanPlugin` skips `meta.hidden: true` siblings in both the
    Levenshtein suggestion corpus (canonical names **and** aliases) and
    the "Available commands" fallback list.
  - `@crustjs/man` filters `meta.hidden: true` subcommands from the
    SUBCOMMANDS section (and skips the section entirely when every
    subcommand is hidden), surfaces flag and arg `choices` as a
    `[choices: ...]` suffix, and includes long flag aliases in OPTIONS
    labels (`-o, --output, --out`, plus `--no-` negation for every long
    spelling on boolean flags).
  - `completionPlugin` bash and fish templates now track positional slot
    index past the resolved command path and emit per-slot choice
    candidates. Variadic-with-choices arguments are handled correctly
    (the choice list applies at every slot from the variadic's declared
    index onwards). The fish template gains a second per-script helper
    `__<ident>_path_at_arg` that the existing `__<ident>_path_is` is
    layered alongside; subcommand and flag rules continue to use the
    original predicate.

  Core / docs:

  - `CommandMeta.hidden` JSDoc now enumerates every tooling surface the
    flag affects (help, completion, did-you-mean, man, skills) and is
    explicit that there is intentionally no analogous `FlagDef.hidden` —
    the workaround for flag-level hiding is to register without a
    description.

### Patch Changes

- f1baa45: `helpPlugin` and `didYouMeanPlugin` are alias-aware.

  `helpPlugin`'s `COMMANDS:` section now renders the canonical name with any aliases inline as `name (alias1, alias2)` — e.g. `issue (issues, i)`. Commands without aliases render unchanged. The canonical name is styled while the alias suffix is plain so the canonical spelling stands out at a glance; column alignment is preserved using the ANSI-aware `padEnd` from `@crustjs/style`.

  `didYouMeanPlugin` includes aliases in its candidate list when matching against an unknown command, but always reports the canonical name in the `Did you mean "X"?` message. So a typo of an alias (`issuess` for `issues`) suggests the canonical (`issue`), and a candidate that matches both an alias and its canonical is deduplicated to a single canonical suggestion.

  Both behaviors require `aliases` on `CommandMeta`, added in the same release of `@crustjs/core`.

- b87e0ee: `helpPlugin` now omits subcommands marked `meta.hidden: true`.

  `formatCommandsSection` filters out subcommands whose `meta.hidden === true`
  before rendering the `COMMANDS:` block. If every subcommand is hidden, the
  section is omitted entirely (no orphan `COMMANDS:` heading). Insertion
  order of the surviving entries is preserved, and alias rendering composes
  correctly — a visible subcommand with aliases still renders as
  `name (alias1, alias2)`.

  Hidden filtering affects help output only. Hidden subcommands remain
  directly invocable by name; routing in `@crustjs/core` does not consult
  `meta.hidden`. This is intentional and load-bearing for internal
  runtime commands like the future `__complete` entrypoint used by
  shell-completion plugins.

  Requires `hidden` on `CommandMeta`, added in the same release of
  `@crustjs/core`.

- 70320f2: Renamed `autoCompletePlugin` to `didYouMeanPlugin`. The old export remains as a deprecated alias and will be removed in 1.0.0. The plugin's behavior is unchanged — it provides "did you mean?" command suggestion via Levenshtein matching, NOT shell tab completion.
- Updated dependencies [075490b]
- Updated dependencies [b87e0ee]
- Updated dependencies [f1baa45]
- Updated dependencies [075490b]
- Updated dependencies [8779692]
- Updated dependencies [82f5ad6]
- Updated dependencies [9db2613]
  - @crustjs/style@0.2.0
  - @crustjs/core@0.0.17

## 0.0.22

### Patch Changes

- df08a3a: Add NO_COLOR-aligned runtime color control.

  `@crustjs/style` now disables colors, but not non-color modifiers, when `NO_COLOR` is set to a non-empty value or when output is non-interactive in auto mode. The default exports also support runtime color overrides via `setGlobalColorMode()` and `getGlobalColorMode()`.

  `@crustjs/plugins` now includes `noColorPlugin()`, which adds `--color` and `--no-color` to a Crust CLI and applies the override for the current run.

  **Breaking:** The capability resolver exports have been renamed for symmetry with the new `resolveModifierCapability`:

  - `resolveCapability` → `resolveColorCapability`
  - `resolveTrueColor` → `resolveTrueColorCapability`

- Updated dependencies [df08a3a]
- Updated dependencies [df08a3a]
- Updated dependencies [67a9f25]
  - @crustjs/style@0.1.0

## 0.0.21

### Patch Changes

- Updated dependencies [def425e]
  - @crustjs/core@0.0.16

## 0.0.20

### Patch Changes

- 285ac24: Add colorful styling and defaults to help output

  - Style help output with ANSI colors for usage, sections, and tokens using `@crustjs/style`
  - Show default values for flags in help text
  - Display boolean negation flags (--no-<name>) for boolean options
  - Improve visual hierarchy with color-coded sections (usage in green, commands/options in cyan, required args in yellow)

- Updated dependencies [9b57c50]
  - @crustjs/style@0.0.6

## 0.0.19

### Patch Changes

- 5e0afa4: Fix inherited flags not being applied to subcommand trees injected by plugins. The help flag (`-h`) now correctly inherits into plugin-added subcommands.
- Updated dependencies [5e0afa4]
  - @crustjs/core@0.0.15

## 0.0.18

### Patch Changes

- 983204f: Add install-scope inference (`installScope` option, `UpdateNotifierInstallScope` type) and scope-aware upgrade commands to `updateNotifierPlugin`. Export `UpdateNotifierPackageManager` and `UpdateNotifierInstallScope` from the package entrypoint. The `updateCommand` callback now receives a third `installScope` argument (breaking for existing callbacks). Update notice output moved from stdout (`console.log`) to stderr (`process.stderr.write`).

## 0.0.17

### Patch Changes

- Updated dependencies [f78b327]
  - @crustjs/core@0.0.14

## 0.0.16

### Patch Changes

- d7bb1aa: Refactor `updateNotifierPlugin` options: make `packageName` required, remove `enabled` option, and move `intervalMs` into a new `cache` config object (`{ adapter, intervalMs? }`) to better co-locate cache-related settings.
- Updated dependencies [944f852]
- Updated dependencies [6dea64c]
  - @crustjs/style@0.0.5
  - @crustjs/core@0.0.13

## 0.0.15

### Patch Changes

- Updated dependencies [b8ebfa4]
  - @crustjs/core@0.0.12

## 0.0.14

### Patch Changes

- 7dc9ede: Simplify `UpdateNotifierCacheAdapter` by removing the unused `packageName` parameter from `read()` and `write()`, allowing `@crustjs/store` instances to be passed directly as the `cache` option.
- Updated dependencies [9f81bcc]
- Updated dependencies [72ea166]
  - @crustjs/core@0.0.11

## 0.0.13

### Patch Changes

- 1715c81: Style update notifier with a colored boxed notice using `@crustjs/style`

## 0.0.12

### Patch Changes

- 96ca6b2: Adopt the new builder-style command API across core and official packages, including inherited flags, lifecycle hooks, plugin usage, and command metadata improvements. Update related tooling, templates, and documentation to align with the new command authoring flow.
- Updated dependencies [96ca6b2]
  - @crustjs/core@0.0.10

## 0.0.11

### Patch Changes

- cae6ea2: Add `updateNotifierPlugin` to `@crustjs/plugins`. The plugin checks the npm registry for newer versions of your package and displays a non-blocking update notice after command execution. It is non-persistent by default, supports optional cache adapters (including `@crustjs/store`) for cross-run caching and dedupe, and uses package-manager-aware update commands with override support. Adopted in the `crust` CLI and the `create-crust` scaffold template by default.

## 0.0.10

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- Updated dependencies [a1f233e]
- Updated dependencies [e3624b2]
  - @crustjs/core@0.0.9

## 0.0.9

### Patch Changes

- Updated dependencies [384e2a9]
  - @crustjs/core@0.0.8

## 0.0.8

### Patch Changes

- Updated dependencies [1364768]
  - @crustjs/core@0.0.7

## 0.0.7

### Patch Changes

- fe4d64d: Make `path` parameter optional in `renderHelp`, defaulting to `[command.meta.name]` for simpler usage

## 0.0.6

### Patch Changes

- Updated dependencies [8c23587]
  - @crustjs/core@0.0.6

## 0.0.5

### Patch Changes

- 8e0b48a: Fix published package metadata containing unresolved workspace and catalog protocols by switching to bun publish
- Updated dependencies [8e0b48a]
  - @crustjs/core@0.0.5

## 0.0.4

### Patch Changes

- dcc258c: switch to use literal string for flags and args types
- Updated dependencies [115d396]
- Updated dependencies [9b951e9]
- Updated dependencies [bdd101f]
- Updated dependencies [dcc258c]
  - @crustjs/core@0.0.4

## 0.0.3

### Patch Changes

- Update domain to crustjs.com, update dependencies, add homepage, and remove flaky cross-compilation tests
- Updated dependencies
  - @crustjs/core@0.0.3
