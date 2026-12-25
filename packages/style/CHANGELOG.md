# @crustjs/style

## 0.7.1

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.

## 0.7.0

### Minor Changes

- [#948](https://github.com/chenxin-yan/crust/pull/948) [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Compose styles left to right with `pipe`. Replace `style.bold.red` with `pipe(red, bold)` to preserve nesting. `createStyle({ output })` now returns a composer: use `paint(red)` or `paint(red, bold)` instead of methods. The `style` singleton, `createPlainStyle`, instance and chain types, and raw ANSI pairs are removed.
  
  Use `fg(color)(text)`, `bg(color)(text)` and `link(url, options)(text)`. Stored pipes follow stdout and the environment at call time. Configured composers bind built-in styles, including nested pipes, to settings captured at creation.

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.

- [#940](https://github.com/chenxin-yan/crust/pull/940) [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
  - With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
  - Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
  - Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
  - `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
  - Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
  - Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.

## 0.6.1

### Patch Changes

- [#913](https://github.com/chenxin-yan/crust/pull/913) [`7b2f4f4`](https://github.com/chenxin-yan/crust/commit/7b2f4f466af97401c0bc89744635e456d348b15f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Parse hex colors once per input and reuse the ANSI sequences in saved `fg()` and `bg()` chains while the color depth stays the same.

- [#914](https://github.com/chenxin-yan/crust/pull/914) [`86ef5b8`](https://github.com/chenxin-yan/crust/commit/86ef5b839023bb9d2116bef50eddfc8856525bb4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Skip color depth detection when applying named styles such as `style.bold.cyan()`. The default `style` still checks the terminal on each call.

- [#912](https://github.com/chenxin-yan/crust/pull/912) [`0e2dd7f`](https://github.com/chenxin-yan/crust/commit/0e2dd7f7825e7836c1503d59c985ed17078bbc91) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Importing `link` on its own no longer bundles the style chain engine, color depth detection, or CSS color names.

## 0.6.0

### Minor Changes

- [#868](https://github.com/chenxin-yan/crust/pull/868) [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `createStyle` and `createPlainStyle` take `output`, the stream the text is written to: `createPlainStyle({ output: process.stderr })`. `overrides.isTTY` is removed; write `output: { isTTY }` instead. A stream is a terminal only when its `isTTY` is `true`; without `output`, `process.stdout` still decides.

### Patch Changes

- [#791](https://github.com/chenxin-yan/crust/pull/791) [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A bundle that uses `createPlainStyle()` or the bare color helpers (`red`, `bold`, …) without `createStyle()` or `link()` no longer includes color depth detection or the hyperlink escape sequence, about 0.2 KB gzip less, as in a CLI built with `help()`.

## 0.5.0

### Minor Changes

- [#772](https://github.com/chenxin-yan/crust/pull/772) [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Behavior change:** `StyleInstance.trueColorEnabled` is removed. Read `style.colorDepth === "truecolor"`, which is what it returned.

- [#711](https://github.com/chenxin-yan/crust/pull/711) [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `table(headers, rows, { border: false })` prints aligned columns without the `|` borders and the separator row: columns are separated by two spaces and lines carry no trailing spaces, as `docker ps` prints them.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#764](https://github.com/chenxin-yan/crust/pull/764) [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--help` starts faster, and is styled and wrapped for the stream it is written to.
  
  - `help()` styles its output for the invocation's `stdout` instead of `process.stdout`: `--help`, the `help` command, and the help `didYouMean({ mode: "help" })` prints. Help captured through `execute({ io })` or `captureExecute()` is plain unless that stream reports a terminal or `FORCE_COLOR` or `--color` forces colors. `renderHelp()` names no stream and still follows `process.stdout`.
  - On a narrow terminal, a description with fewer than 16 columns left beside its label goes on the lines below the label. Descriptions used to wrap to at least 20 columns however little room was left. Text still breaks only at spaces, so a label or a word wider than the terminal overflows it.
  - Outside Windows, Core no longer loads `node:tty`, and `node:net` with it, to learn that a pipe or a file is not a terminal, nor on Linux for `/dev/null`: one `fstat` answers it. This runs whenever something reads `stdout.isTTY` or `stdout.columns`, as help does.
  - A built CLI no longer bundles the chainable `style` object for help, `@crustjs/style` builds its Unicode property patterns the first time it measures a string that is not printable ASCII, and a parent's help lists children that have only metadata in one pass.
  
  **Behavior change:** the styling a description, an example, or a section body carries now follows the rules of help's own styling, from `help()` and from `renderHelp()`. On a terminal with `NO_COLOR` or `--no-color`, their colors go and their bold, underline, and hyperlinks stay; a description's own colors used to stay, and a section body used to lose everything. Where no ANSI goes (a pipe or file, `TERM=dumb`, `FORCE_COLOR=0`), help prints none; a description's or an example's styling used to stay.

## 0.4.1

### Patch Changes

- [#663](https://github.com/chenxin-yan/crust/pull/663) [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/style` treats `TERM=dumb` as no ANSI support, like Node's `tty` color detection.
  
  **Behavior change:** on a terminal with `TERM=dumb`, modifiers (`bold`, links) are no longer emitted, and `COLORTERM=truecolor` no longer turns colors on. `FORCE_COLOR` still forces escape codes.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.

## 0.4.0

### Minor Changes

- [#589](https://github.com/chenxin-yan/crust/pull/589) [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `createPlainStyle()`: plain style functions (`bold`, `red`, …) with fixed settings. It takes the same options as `createStyle()` and gives the same output, without chaining, `open`/`close`, or `fg`/`bg`, so importing it does not bundle the chain engine. Pass `overrides: { isTTY }` to decide color for a stream other than stdout. Its return type, `PlainStyle`, is exported.
  
  The default themes of `@crustjs/prompts` and `@crustjs/progress` use it to decide color from their own output stream, so apps that use prompts or spinners no longer bundle the chain engine. Output is unchanged.

- [#584](https://github.com/chenxin-yan/crust/pull/584) [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** bare color and modifier exports (`bold`, `red`, `bgYellow`, …) are now plain functions. `bold.red` on a bare export no longer chains; use `style.bold.red`, or nest calls (`bold(red(text))`). Bare exports also no longer carry `open`/`close`; read them from `style.bold`. Calling a bare export, directly or as a tagged template, works as before and follows the same `NO_COLOR`, `FORCE_COLOR`, and TTY rules. Their new `PlainStyleFn` type is exported.
  
  Importing a bare export no longer bundles the chain engine, color parsing, or CSS color names, so apps that use `help()` ship smaller bundles. Chaining on `style` and `createStyle()` instances is unchanged.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#592](https://github.com/chenxin-yan/crust/pull/592) [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Spinners and progress indicators without a `sink` or ambient terminal output now write standard error through the same writer as `@crustjs/core`'s default `stderr`, so inside a Command Action they stay in order with the action's `stderr()` lines and restore the cursor even when the process exits right away. Their default colors now follow only their own output, so creating a spinner no longer touches `process.stdout`, and `@crustjs/style` no longer reads `process.stdout` when `overrides.isTTY` is given.
  
  **Behavior change:** on macOS and Linux the default output is written synchronously to file descriptor 2, so replacing `process.stderr.write` no longer captures it. Pass a `sink` or use `withTerminalIO()` to capture spinner output.

- [#513](https://github.com/chenxin-yan/crust/pull/513) [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Create the `Intl.Segmenter` used by the Node `stringWidth()` fallback on first non-ASCII measurement instead of at import, and measure ANSI-styled ASCII without grapheme segmentation.

- [#529](https://github.com/chenxin-yan/crust/pull/529) [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Importing `@crustjs/style` is cheaper: chain methods and `fg`/`bg` now live on one shared prototype instead of being defined on every chain function. Chaining and `AnsiPair` behavior are unchanged; `open`/`close` remain own properties of each chain.

- [#530](https://github.com/chenxin-yan/crust/pull/530) [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/style` now tree-shakes: the default instance, its named color helpers, and the code tables are side-effect-free to bundlers, so importing only `stringWidth`, `padEnd`, or `table` no longer bundles the color engine (`stringWidth` alone: ~12 KB → ~2 KB minified).

## 0.3.6

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.

## 0.3.5

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.

## 0.3.4

### Patch Changes

- [#463](https://github.com/chenxin-yan/crust/pull/463) [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Snapshot RGB tuple inputs to `fg`/`bg` chains so later caller mutation cannot change retained or cached styles

## 0.3.3

### Patch Changes

- [#402](https://github.com/chenxin-yan/crust/pull/402) [`4350974`](https://github.com/chenxin-yan/crust/commit/4350974af6b81ce9f0db1e3951cdf8b7b0b43b3d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Align the Node/Deno `stringWidth` fallback with `Bun.stringWidth` on common terminal text: escape sequences are consumed the way Bun does (colon-parameter SGR, incomplete trailing CSI, unterminated OSC, DCS/PM/APC strings and two-byte ESC sequences no longer count as columns, and ESC followed by CAN/SUB/ST does not split emoji clusters), a lone regional indicator measures one column, conjoining Hangul jamo medials/finals are zero-width, and a cluster led by a prepend/format mark (`"\u0600a"`) keeps its base's width. Padding, tables and prompt line counts on Node and Deno now render like Bun for these inputs.

## 0.3.2

### Patch Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `table()` accepts readonly headers, rows, and `align` arrays (e.g. `as const` data); mutable inputs and output are unchanged.

## 0.3.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

## 0.3.0

### Minor Changes

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: simplify color inputs, styling, and formatting APIs.
  
  - Colors accept only 3-/6-digit hex, `rgb(r, g, b)`/`rgb(r g b)` strings, integer `[r, g, b]` tuples, and the 148 named CSS colors. Other CSS notation, alpha forms, packed numbers, and channel objects throw `TypeError`. `ColorString` provides named-color autocomplete and hex/RGB hints. Literal-checking types `StrictColorString`, `CssColorFunctionString`, `NonStringColorInput`, `ColorInputCandidate`, and `CheckedColorInput` are removed.
  - Removed deprecated helpers: `rgb`, `bgRgb`, `hex`, `bgHex`, `rgbCode`, `bgRgbCode`, `hexCode`, `bgHexCode`, and `parseHex`. Use depth-aware `fg`/`bg`; their color-depth argument is also removed, so use `createStyle({ mode, overrides })` for deterministic depth.
  - Static `*Code` exports, `applyStyle`, `composeStyles`, `fgCode`, `bgCode`, `linkCode`, `resolveColorDepth`, and `StyleInstance.apply` are removed. Call chainables directly (`bold(text)`), pass them as `StyleFn`, use `chain.open`/`chain.close` for manual composition, and use `link`/`style.colorDepth`. `ChainableStyleFn` and `StyleInput` are now exported.
  - `setGlobalColorMode`/`getGlobalColorMode` are removed. The default facade, top-level helpers, and stored sub-chains re-resolve environment/TTY capabilities on each call; `createStyle()` instances stay frozen. `FORCE_COLOR=0`/`false` disables ANSI; `1`/`2`/`3` forces 16/256/truecolor depth and overrides `NO_COLOR` and non-TTY. Other values force color at detected depth. `ColorMode` (`"auto"`, `"always"`, `"never"`) is instance-only.
  - `CapabilityOverrides` gains `forceColor`, `colorTerm`, and `term`; omitted properties read their corresponding runtime input, while explicit `undefined` simulates an unset variable. `TrueColorOverrides` is removed. Instance `fg`/`bg` chain pairs use resolved depth (empty at `"none"`); facade chain pairs remain static truecolor bytes.
  - Markdown theme exports (`MarkdownTheme`, `PartialMarkdownTheme`, `ThemeSlotFn`, `CreateMarkdownThemeOptions`, `createMarkdownTheme`, `defaultTheme`), list helpers/types (`unorderedList`, `orderedList`, `taskList`, `UnorderedListOptions`, `OrderedListOptions`, `TaskListOptions`, `TaskListItem`), and `wrapText`/`WrapOptions` are removed. `table` remains, but `TableOptions` retains only `align`; `minColumnWidth`, `cellPadding`, `separatorChar`, and `borderChar` are removed.
  - `visibleWidth` becomes `stringWidth(text)`, aware of ANSI, CJK, combining marks, and emoji. Padding helpers are unchanged.

## 0.2.0

### Minor Changes

- 075490b: **Color redesign:** added a single canonical `fg` / `bg` pair powered by
  [`Bun.color()`](https://bun.com/docs/runtime/color), plus depth-aware
  fallback so dynamic colors automatically downgrade to `ansi-256` or
  `ansi-16` on terminals that don't support truecolor. The earlier
  `rgb` / `bgRgb` / `hex` / `bgHex` helpers (and their `*Code` /
  `style.*` variants) are kept as `@deprecated` aliases and will be
  removed in v1.0.0.

  ### Added
  - `fg(text, input)` / `bg(text, input)` — apply a foreground or
    background color from anything `Bun.color()` accepts. Output adapts to
    the resolved `ColorDepth` (see _Fallback_ below).
  - `fgCode(input)` / `bgCode(input)` — deterministic `AnsiPair` factories
    for composition. Always emit `ansi-16m`; runtime capability gating
    happens at apply time.
  - `style.fg(text, input)` / `style.bg(text, input)` on style instances
    and the runtime `style` facade.
  - `ColorInput` type — accepted by every dynamic-color helper.
  - `ColorDepth` type — `"truecolor" | "256" | "16" | "none"`.
  - `resolveColorDepth(mode, overrides?)` — resolves the active color
    depth for any emission decision.
  - `colorDepth` property on `StyleInstance` (and the default `style`
    facade).

  ### Deprecated

  The following exports continue to work with their original signatures
  and error contracts (`RangeError` for out-of-range RGB, `TypeError` for
  malformed hex). They emit `@deprecated` JSDoc warnings in IDEs and
  `tsc`, and will be removed in v1.0.0. Migrate at your leisure.

  | Deprecated                     | Replacement                                                       |
  | ------------------------------ | ----------------------------------------------------------------- |
  | `rgb(text, r, g, b)`           | `fg(text, [r, g, b])`                                             |
  | `bgRgb(text, r, g, b)`         | `bg(text, [r, g, b])`                                             |
  | `hex(text, "#rrggbb")`         | `fg(text, "#rrggbb")`                                             |
  | `bgHex(text, "#rrggbb")`       | `bg(text, "#rrggbb")`                                             |
  | `rgbCode(r, g, b)`             | `fgCode([r, g, b])`                                               |
  | `bgRgbCode(r, g, b)`           | `bgCode([r, g, b])`                                               |
  | `hexCode("#rrggbb")`           | `fgCode("#rrggbb")`                                               |
  | `bgHexCode("#rrggbb")`         | `bgCode("#rrggbb")`                                               |
  | `parseHex("#rrggbb")`          | Pass the hex string directly to `fg` / `bg` / `fgCode` / `bgCode` |
  | `style.rgb(text, r, g, b)`     | `style.fg(text, [r, g, b])`                                       |
  | `style.bgRgb(text, r, g, b)`   | `style.bg(text, [r, g, b])`                                       |
  | `style.hex(text, "#rrggbb")`   | `style.fg(text, "#rrggbb")`                                       |
  | `style.bgHex(text, "#rrggbb")` | `style.bg(text, "#rrggbb")`                                       |

  ### Input surface

  `fg`, `bg`, `fgCode`, and `bgCode` accept any input `Bun.color()`
  understands:
  - Hex (`"#f00"`, `"#ff0000"`, `"#ff000080"`)
  - Named CSS colors (`"red"`, `"rebeccapurple"`)
  - `rgb()` / `rgba()` strings (`"rgb(0, 128, 255)"`)
  - `hsl()` / `hsla()` strings (`"hsl(120, 100%, 50%)"`)
  - `lab()` strings
  - Numeric literals (`0xff0000`)
  - `{ r, g, b, a? }` objects
  - `[r, g, b]` and `[r, g, b, a]` arrays

  ### Fallback

  Dynamic colors now resolve at runtime against the terminal's color depth:

  | Resolved depth | Detection (in `"auto"` mode)                                                             |
  | -------------- | ---------------------------------------------------------------------------------------- |
  | `"truecolor"`  | `COLORTERM=truecolor\|24bit`, or `TERM` contains `truecolor`/`24bit`/ends with `-direct` |
  | `"256"`        | `TERM` contains `256color`                                                               |
  | `"16"`         | Any other TTY value                                                                      |
  | `"none"`       | Not a TTY, `NO_COLOR=1`, `TERM=dumb`, or `mode === "never"`                              |
  - Standalone `fg` / `bg` resolve depth on every call through the runtime
    `style` facade, so `setGlobalColorMode("never")`, `NO_COLOR=1`, and
    changes to `TERM` / `COLORTERM` continue to gate emission as expected.
  - `style.fg` / `style.bg` on instances created by `createStyle()` capture
    the depth at construction time (consistent with how `mode` is locked).
  - Invalid color inputs raise `TypeError` at every depth — including
    `"none"` — so user bugs are not silently masked when colors are off.
  - The deprecated helpers above are still gated on `trueColorEnabled`
    exactly as before; they don't participate in depth fallback.

  ### Compatibility
  - All deprecated exports keep their original behavior, signatures, and
    error contracts.
  - Truecolor escape bytes from `fg` / `fgCode` for the same input are
    byte-identical to the deprecated helpers (e.g. `fg("x", [0, 128, 255])`
    produces the exact same sequence as `rgb("x", 0, 128, 255)`).
  - `trueColorEnabled` is retained on `StyleInstance` and equals
    `colorDepth === "truecolor"`.

  ### Public API removed
  - `resolveColorCapability(mode, overrides?)` and
    `resolveTrueColorCapability(mode, overrides?)` have been removed in
    favor of `resolveColorDepth(mode, overrides?)`. They were thin
    wrappers over the depth resolver:
    - `resolveColorCapability(...)` → `resolveColorDepth(...) !== "none"`
    - `resolveTrueColorCapability(...)` → `resolveColorDepth(...) === "truecolor"`
      Migrating: replace each call with the equivalent comparison. The
      depth tier carries strictly more information — e.g.
      `resolveTrueColorCapability(...) === false` previously hid whether
      the terminal supported `"256"` or `"16"` color; the depth value
      surfaces that distinction directly. The instance properties
      `style.colorsEnabled` and `style.trueColorEnabled` remain available
      for already-resolved styles.

- 075490b: **DX upgrade — chains, tagged templates, and defensive inputs.**

  The `style.bold.red(...)` chain API now supports tagged template literals,
  dynamic-color extensions, and reuse as ANSI pairs. Every chainable is
  simultaneously a function, a chain root, and an `AnsiPair`.

  ### Added
  - **Chainable getters carry `open` / `close`**: every `ChainableStyleFn`
    (e.g. `style.bold`, `style.bold.red`, top-level `bold`) now extends
    `AnsiPair`. `composeStyles(bold, red, bgYellow)` and
    `applyStyle("error", style.bold.red)` work without going through the
    `*Code` factories.
  - **Tagged template literals**:
    ```ts
    style.bold.red`Build in ${ms}ms`;
    style.bold`Build ${style.cyan`./dist`} in ${ms}ms`; // nested
    ```
  - **`fg` / `bg` chain methods and chain-root form**:
    ```ts
    style.bold.fg("#ff8800")("warning"); // extension
    style.fg("rebeccapurple").italic("emphasis"); // chain root (1-arg)
    ```
  - **Optional `depth` parameter on standalone `fg` / `bg`**:
    `fg("text", "#ff8800", "256")` for deterministic output without
    `createStyle()`.
  - **Top-level helpers are forwarders**: `bold`, `red`, etc. and
    `style.bold` etc. re-resolve the current runtime instance on every
    call/property access. Captured references like `const myBold = bold`
    honor later `setGlobalColorMode()` flips.

  ### Behavior changes
  - **`fg("", "garbage")` now throws** `TypeError: Invalid color input: "garbage"`.
    The color is validated before any empty-text short-circuit, so callers
    can no longer accidentally mask invalid color bugs by passing empty
    strings.
  - **Nullish text returns `""` defensively**: `red(undefined)`,
    `bold(null)`, and `applyStyle(null, pair)` previously crashed with
    `TypeError: undefined is not an object` from inside `String.prototype.includes`.
    They now return `""` (matching ansis semantics). JS callers that
    bypass TypeScript types no longer crash.
  - **`style.link` validates URLs even when hyperlinks are disabled**:
    invalid URLs throw `TypeError` regardless of TTY / mode, so callers
    can't smuggle malformed URLs through non-TTY paths.
  - **`TERM=dumb` is now matched case-insensitively** in
    `resolveColorDepth` (`DUMB` / `Dumb` / `dUmB` previously fell through
    to `"16"` instead of `"none"`).

  ### Improved
  - **Hyperlink error messages echo the bad value**: `Invalid hyperlink URL: "https://example.com/with space" must contain only printable ASCII characters without spaces.`
  - **JSDoc filled in** for `setGlobalColorMode`, `getGlobalColorMode`,
    `link`, `linkCode`, `fgCode`, `bgCode`. The `setGlobalColorMode` doc
    now describes capture semantics: top-level / leaf forwarders re-resolve;
    sub-chain captures (`const x = style.bold.red`) snapshot at access
    time (matching chalk / ansis).

  ### Caveats
  - Captured sub-chains snapshot at access time. To stay dynamic, capture
    the leaf and chain at the call site (`const fmt = style.bold; fmt.red("x")`).
  - `chain.open + text + chain.close` matches `chain(text)` only when
    adjacent chain steps have distinct close codes. Same-close adjacent
    steps (e.g. `bold.dim`) emit re-open bytes inside `chain(text)` that
    are not part of `chain.close`. Use `chain(text)` for emission and
    reserve `open` / `close` for `composeStyles` / `applyStyle`.

- 82f5ad6: **Strict inline color literals — typo-safe `fg` / `bg`.**

  Inline string literals passed to `fg` / `bg` / `fgCode` / `bgCode` (and
  the corresponding `style.fg` / `style.bg` / chain `.fg` / `.bg` methods)
  are now validated at compile time against a `StrictColorString` subset:
  - 148 CSS named colors (e.g. `"rebeccapurple"`)
  - `#rrggbb` / `#rgb` / `#rrggbbaa` hex
  - CSS color-function notation: `rgb()`, `rgba()`, `hsl()`, `hsla()`,
    `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`,
    `color-mix()`

  ```ts
  fg("ok", "rebeccapurple"); // ✅ valid named color
  fg("ok", "#ff0000"); // ✅ valid hex
  fg("ok", "oklch(60% 0.2 240)"); // ✅ valid CSS function

  fg("bad", "rebbecapurple"); // ❌ compile error (typo)
  fg("bad", "not-a-color"); // ❌ compile error (arbitrary)
  fg("bad", "ff0000"); // ❌ compile error (missing `#`)
  ```

  Dynamic `string`, `ColorString`, and `ColorInput` values keep flowing
  through unchanged, so theme tokens loaded from JSON / `process.env` /
  arbitrary user input still type-check exactly as before. Template
  literal types validate the _shape_ only; structurally-valid-looking
  literals like `"#"` or `"rgb(banana)"` still type-check and raise
  `TypeError` at runtime via `Bun.color()`.

  The change is delivered as a single generic conditional on each public
  signature — no function overloads and no runtime change. New helper
  types are exported for users who want to build their own strict
  wrappers:
  - `StrictColorString` — the literal subset
  - `CssColorFunctionString` — color-function template branch
  - `NonStringColorInput` — non-string `ColorInput` branches
  - `ColorInputCandidate` — generic constraint
  - `CheckedColorInput<T>` — conditional helper

  **Public surface trimmed.** Three exports with no documented use case
  were removed from the package root. Each remains importable inside the
  package but is no longer part of the public API:

  | Removed export                 | Migration                                                  |
  | ------------------------------ | ---------------------------------------------------------- |
  | `LiteralUnion`                 | Use `NamedColor` directly, or your own `string & {}` shape |
  | `buildDefaultMarkdownTheme(s)` | `createMarkdownTheme({ style: { mode: ... } })`            |
  | `reset` (ANSI `\x1b[0m`)       | Use `"\x1b[0m"` directly                                   |

  Deprecated v0.x compatibility helpers (`rgb`, `hex`, `parseHex`, etc.)
  are unaffected and remain exported until v1.0.0 per the bun-color
  redesign contract.

## 0.1.0

### Minor Changes

- df08a3a: Add NO_COLOR-aligned runtime color control.

  `@crustjs/style` now disables colors, but not non-color modifiers, when `NO_COLOR` is set to a non-empty value or when output is non-interactive in auto mode. The default exports also support runtime color overrides via `setGlobalColorMode()` and `getGlobalColorMode()`.

  `@crustjs/plugins` now includes `noColorPlugin()`, which adds `--color` and `--no-color` to a Crust CLI and applies the override for the current run.

  **Breaking:** The capability resolver exports have been renamed for symmetry with the new `resolveModifierCapability`:
  - `resolveCapability` → `resolveColorCapability`
  - `resolveTrueColor` → `resolveTrueColorCapability`

### Patch Changes

- df08a3a: Fix `apply()` stripping modifier ANSI codes when only colors are disabled (e.g. `NO_COLOR` on a TTY). `apply()` now distinguishes registered modifier pairs from color pairs and gates each on `modifiersEnabled` / `colorsEnabled` independently, matching the behaviour of chained methods like `s.bold()`.

  Centralize modifier classification in `styleMethodRegistry` via new `modifierNames`, `isModifierName`, and `isModifierPair` exports, removing the hardcoded modifier list duplicated in `applyChain`. A compile-time assertion enforces that every modifier name remains a valid registered style method.

- 67a9f25: Add OSC 8 hyperlink styling primitives to `@crustjs/style` via `linkCode()`, `link()`, and `style.link()`, so CLIs can emit clickable terminal links instead of only visually styled link text.

  Hyperlinks now follow the package's mode-aware runtime behaviour: they emit in `always` mode, emit in `auto` mode when stdout is a TTY, and return plain text in `never` mode. The package docs now also explain how OSC 8 link emission relates to the markdown theme's visual link slots.

## 0.0.6

### Patch Changes

- 9b57c50: Honor explicit capability overrides even when they are set to `undefined` so
  auto color detection stays deterministic in tests and other controlled
  environments.

## 0.0.5

### Patch Changes

- 944f852: Remove `stripAnsi` export from `@crustjs/style`. Users should use Bun's built-in `Bun.stripANSI()` function instead for stripping ANSI escape sequences from strings.

## 0.0.4

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.

## 0.0.3

### Patch Changes

- 6d666b3: Add truecolor (24-bit) RGB and hex color support.

  New direct styling functions: `rgb`, `bgRgb`, `hex`, `bgHex`. New ANSI pair factories for composition: `rgbCode`, `bgRgbCode`, `hexCode`, `bgHexCode`, and `parseHex` for hex-to-RGB conversion.

  Truecolor capability detection via `resolveTrueColor()` gates dynamic colors in `"auto"` mode using `COLORTERM` and `TERM` environment variable heuristics. In `"always"` mode, truecolor sequences are always emitted. In `"never"` mode, plain text is returned. Dynamic color methods are also available on `StyleInstance` (`style.rgb(...)`, `style.hex(...)`, etc.) with the same mode-aware gating.

  No automatic fallback to 256 or 16 colors — unsupported terminals may approximate or ignore truecolor sequences without runtime errors.

## 0.0.2

### Patch Changes

- 0092dcc: Add chainable style composition via property access, enabling usage like `style.bold.red("text")` while preserving existing call syntax.

  Derive style method names and mappings from a single registry so runtime behavior and TypeScript types stay in sync when ANSI methods are added or changed.

## 0.0.1

### Patch Changes

- 051fd44: Introduce @crustjs/style — a terminal styling foundation for Crust with ANSI-safe styling primitives, color mode awareness (auto/always/never), ANSI-aware text layout utilities, list and table block helpers, and a semantic markdown theme covering all GFM constructs. Zero runtime dependencies.
