# @crustjs/core

## 0.8.1

### Patch Changes

- [#892](https://github.com/chenxin-yan/crust/pull/892) [`6b2544b`](https://github.com/chenxin-yan/crust/commit/6b2544b8d483014901a9bad038179b9f7e91015c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A program that imports only part of `@crustjs/core` no longer bundles the values other modules created as they loaded (the keys a Command Snapshot reads, the output stream prototype, the empty owned-keys record, the Context symbols). A bundle that imports only `CrustError` goes from 1,463 to 573 bytes minified.

- [#890](https://github.com/chenxin-yan/crust/pull/890) [`9945457`](https://github.com/chenxin-yan/crust/commit/9945457de10743f32bf01bad94562e4b87be29d4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking a CLI costs less: `Crust` now declares the variance of six of its type parameters, so TypeScript no longer works it out by comparing every member of the class on the first `.command()` or `defineCommand()`. A three-command CLI with `help()` and `version()` needs 24% fewer type instantiations (16,334 to 12,388). Which apps are assignable to which `Crust` types is unchanged.

- [#893](https://github.com/chenxin-yan/crust/pull/893) [`fc1d6fb`](https://github.com/chenxin-yan/crust/commit/fc1d6fb1749a5963712d3bdb536c2f6dbb4c44f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking `.extend()` costs less when every Extension passed is one its checks cannot fail for: it provides no Context, adds no command, uses no Context in its hooks, and the root has the metadata it requires, as `help()` and `version()` do. The benchmark's three-command CLI needs 4% fewer type instantiations (12,388 to 11,864).

- [#909](https://github.com/chenxin-yan/crust/pull/909) [`29585a1`](https://github.com/chenxin-yan/crust/commit/29585a1ccc48ecf650137602da40afe02485407b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking change in a patch release:** An install that allows `@crustjs/core@^0.8.0` can pick up this change without a manifest edit. Existing `app.run()` calls will fail, including tool calls from older versions of `@crustjs/mcp`. Upgrade MCP alongside Core, or pin Core to `0.8.0` until you migrate.
  
  Import `run`, `at`, and `runCommand` from `@crustjs/core` instead of calling them as methods. Use `run(app, path, input, options)`, `at(app, path)`, or `runCommand(context, path, input, options)` inside an action. Bound handles still use `handle.run(input, options)`. Terminal-only apps keep calling `app.execute()` without bundling the programmatic runner.

- [#910](https://github.com/chenxin-yan/crust/pull/910) [`f14d772`](https://github.com/chenxin-yan/crust/commit/f14d772d62bb0b79dd6878d2e05b593d366e0b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking change in a patch release:** Core now ignores the return value of `.defaults()` hooks, so it silently skips stored defaults supplied by older versions of `@crustjs/config`. Older prompt and JSON input hooks can throw when they call removed context methods. Upgrade `@crustjs/config` and `@crustjs/extensions` alongside Core and migrate custom hooks, or pin Core to `0.8.0` until you can.
  
  Import `bindInput(ctx, input)` and `bindText(ctx, input, options?)` from `@crustjs/core` instead of calling methods on the hook context. Keep `.defaults()` in the chain and call `bindDefaults(ctx, values)` inside the hook instead of returning values. Extensions that only observe or render a command no longer pull in structured input binding.

- [#894](https://github.com/chenxin-yan/crust/pull/894) [`d85f3e7`](https://github.com/chenxin-yan/crust/commit/d85f3e7dec1c68956b9e5c6fac8c57d36db4babe) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking an inline `.command()` costs less: the command's shape is read from the recipe builder's state once, instead of being assembled into a definition and taken apart again, twice. A CLI of 100 inline commands needs 20% fewer type instantiations (115,294 to 91,850); the benchmark's three-command CLI needs 9% fewer (11,864 to 10,828).

- [#903](https://github.com/chenxin-yan/crust/pull/903) [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let bundlers drop unused Extension and Context factories. Built CLIs skip definition checks already made at build time and freezing of internal prepared nodes, while still copying the caller's argument and flag definitions.

- [#902](https://github.com/chenxin-yan/crust/pull/902) [`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Avoid copying argv at each routing step. Prepare flag checks and Extension hook lists once per command tree, and create the snapshot projector only when an invocation reads a command. `execute()` with injected streams now also reports cancellation when a signal arrives during synchronous work.

- [#901](https://github.com/chenxin-yan/crust/pull/901) [`cb3a100`](https://github.com/chenxin-yan/crust/commit/cb3a10025c80df9dd3b9ae360b65f017e2115881) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript type-checking instantiations and allocated types for `Crust` command builders by flattening `FlagDef` into concrete interfaces and short-circuiting common `.args()`, `.flags()`, `.extend()`, `.action()`, `.output()`, and `.group()` type paths.

- [#895](https://github.com/chenxin-yan/crust/pull/895) [`162ea07`](https://github.com/chenxin-yan/crust/commit/162ea07e7f075a453dac25d5a9279ebf78534fb2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking `.args()` with several plain arguments costs less: a call whose arguments have literal names, no `variadic`, `schema` or `parse`, and no required argument after an optional one now skips the per-argument checks, as a call with one such argument already did. The benchmark's three-command CLI needs 4% fewer type instantiations (10,828 to 10,446).

- [#924](https://github.com/chenxin-yan/crust/pull/924) [`690ac46`](https://github.com/chenxin-yan/crust/commit/690ac46744d5f29e003645e00451faac40a19194) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Validated Bun runtime packages without bundler plugins reuse the completion scripts they already ship. Keep the app selected at build time stable at launch. Missing scripts and other targets render live. Live value callbacks still run on demand. Upgrade Core alongside completion: the new `builtEntryName(context)` helper in `@crustjs/core/tooling` identifies the app whose build hooks ran. `__CRUST_ENTRY__` is reserved for the build.

- [#918](https://github.com/chenxin-yan/crust/pull/918) [`0d184af`](https://github.com/chenxin-yan/crust/commit/0d184afbab9b0142dc117ca4578c2cd5d878d42c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Register each Extension id only once per app. `.extend()` now rejects duplicates within a call or across calls instead of replacing an Extension and removing flags an action relies on. TypeScript also rejects a later duplicate when every successful branch of a conditional tuple spread registers that id. If you configured an Extension by registering it again, register only the configured version.
- Updated dependencies [[`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357)]:
  - @crustjs/utils@0.5.1

## 0.8.0

### Minor Changes

- [#804](https://github.com/chenxin-yan/crust/pull/804) [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Setting `CRUST_INTERNAL_BUILD=1` in the environment no longer turns off the definition checks when a CLI runs from source. Code a built CLI leaves out is now marked by the `__CRUST_BUILT__` constant, which `crust build` defines and no environment can set.

- [#794](https://github.com/chenxin-yan/crust/pull/794) [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - With `strictFunctionTypes` turned off in your `tsconfig.json`, a builder is no longer assignable to a builder whose flags, arguments or Contexts differ, as with the option on: `const a: typeof plain = plain.flags({ token: { type: "string", required: true } })` is now a compile error there too. `run()` and `at()` on a builder union such as `(condition ? strict : plain).run([])` stay a compile error with the option off.

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `run()` and `ctx.bindInput()` now check and copy a supplied `type: "json"` value, with or without a schema. A value that is not JSON data, such as `NaN` or `{ nested: new URL(...) }`, fails with `PARSE`, and mutating the bound value no longer changes the object passed in. An error that a getter in a `type: "json"` value throws, from `run()`, `ctx.bindInput()` or `parseCommandInput()`, is now passed on as thrown instead of becoming `PARSE`: if you handle `PARSE` for such input, handle that error too.
  
  A hole in a list given to a repeatable flag through `run()` or `ctx.bindInput()`, of any type, now fails with `PARSE`, as an explicit `undefined` in the list already did.

- [#867](https://github.com/chenxin-yan/crust/pull/867) [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** after an unknown command or a malformed command line, an Extension's `onError` hook gets the flags that line gave in `ctx.flags`, with `ctx.sources.flags` saying `argv`; environment fallbacks and defaults are not applied there, and a malformed token gives nothing. Building them may run a supplied flag's `parse` again, so `parse` should have no once-only side effect. `ctx.command` is the last command routing matched, not always the root: `app math ad` gives `math`. A hook that relied on empty `flags` or on the root there must check `ctx.sources.flags` or `ctx.commandPath` instead.

- [#865](https://github.com/chenxin-yan/crust/pull/865) [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** upgrade `@crustjs/core` together with `@crustjs/env` and `@crustjs/config` if your CLI uses them: an older Env or Config fails to load with this Core, and this release's with an older Core. `@crustjs/core/tooling` exports `parseValue(def, text, subject)` and no longer exports `parseFlagValues()` or the `FlagEnvironment` type. Replace a `parseFlagValues()` call with one `parseValue()` call per value, passing the variable's text yourself.
  
  `parseValue()` converts one declared value from its text as the text of a flag's environment variable is converted: `delimiter`, `choices`, `parse` or built-in coercion, the `default` for text that holds no value, `required`, then the definition's Standard Schema. It resolves to `{ value }`, and its built-in messages call the value by `subject`, your words for it.
  
  ```ts
  // before
  const { port } = await parseFlagValues({ port: { type: "number", env: "PORT" } }, process.env);
  // after
  const { value: port } = await parseValue({ type: "number" }, process.env.PORT, "$PORT");
  ```
  
  `parseValue()` reads no `env`, checks no `requires` and takes no `count` or `exclusive` definition: choose the variable and pass its text. Built-in conversion messages do not repeat the text, but a `parse` function's message and cause, a schema's issue messages and paths, and an error a schema throws are passed on as written.
  
  An invalid JSON value's message now leads with an example and gives the quoting tip for the command line only; the type error for an async `parse` suggests `schema` instead of `run()`.
  
  - **`@crustjs/config`:**
    - A setting no command takes as a flag is no longer checked for flag spellings: a `short` longer than one character no longer makes reading it throw `DEFINITION`.
    - The error for a setting's `default` that its own `parse` refuses names the setting (`Failed to parse "when": …`) instead of `--value`.
    - The message a setting's `parse` throws is shown as written. Before, text in it that matched Core's own wording was replaced.

- [#876](https://github.com/chenxin-yan/crust/pull/876) [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a selected Renderer's `error` now prints a failure in place of a function an `onError` hook returned. Every `onError` hook still runs first, in `.extend()` order, and may add to the error; the first function returned prints only when no Renderer with `error` was selected, or for a cancellation, which a Renderer's `error` never receives, and is the outcome's `by` only then. An `onError` printer that must show under a Renderer, such as a `--debug` stack under `--json`, should add what it shows to the error instead.
  
  When routing or argv syntax fails, Core now calls the Renderer selector after the `onError` hooks, as it calls it after setups otherwise, with the context they get, whose `flags` hold what the command line gave, so such failures render through the selected Renderer. A selector that throws or returns `undefined` leaves Core's default.
  
  `onError` hooks get `ctx.defer(cleanup)`, callable while the hooks run: the cleanup runs once the failure has been rendered, last registered first, also when rendering threw; one that throws is reported as a cleanup failure.
  
  The Renderer selector's `ctx.flags` is typed as `onError`'s is, each flag possibly `undefined`, since it now also runs after a routing or argv failure.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `rendersResult(stdout)` tells an action whether the Renderer selected for its invocation renders the action's result: `true` when a selector returned a Renderer with `result`, for the `stdout` the action and its Contexts receive, and `false` without one and for any other stream. An action returns its data instead of printing it without naming the Extension or flag that selected the Renderer.

- [#788](https://github.com/chenxin-yan/crust/pull/788) [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `Crust` drops its unused `Name` type parameter, so it has nine type parameters instead of ten. Breaking for code that writes the ninth type argument, `Name` (`string` or a name literal): remove it, and a tenth, `Caps`, becomes the ninth. `new Crust("name")` and code that writes at most eight type arguments are unchanged.

- [#791](https://github.com/chenxin-yan/crust/pull/791) [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--help` on a command with many subcommands starts faster: help lists each subcommand from its metadata instead of building a documentation entry for it. For 200 subcommands this is about 15% fewer instructions on Bun and 4% on Node. The output is unchanged.
  
  `@crustjs/core/tooling` exports `listedChildren(command)`: a command's listed children, each with its name, `meta`, and `.group()` heading, in listing order, read without building a lazily defined child. A `buildCommandDocumentation()` entry now documents its `children` the first time they are read, so a renderer that never reads them never builds a child.

- [#821](https://github.com/chenxin-yan/crust/pull/821) [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/core/tooling` no longer exports `isInstalledCommandName()`, `INSTALLED_COMMAND_NAME_RULE` or `formatDefault()`, and none of the three has a public replacement. Core never used the name rule: it checks the file and package names `crust build`, `create-crust`, shell completion and man pages write. The Crust packages now share it through `@crustjs/utils`, an internal package that `@crustjs/man` and `@crustjs/completion` gain as a dependency. The rule itself is unchanged and the `crust build` documentation states it: letters, digits, `.`, `_`, and `-`, starting with a letter or digit. `formatDefault()` had no caller outside Core; `formatDescription()` still writes a default into a description.

- [#811](https://github.com/chenxin-yan/crust/pull/811) [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The error for a missing required flag now lists other ways to provide the value:
  
  ```text
  Missing required flag "--org". You can also:
    - set environment variable ACME_ORG
    - set "org" in acme.config.json
    - set "org" in /home/me/.config/acme/config.json
  ```
  
  - **`@crustjs/core`:**
    - A flag with `env` gets a step for its variables: `Missing required flag "--token". You can also set environment variable APP_TOKEN`. Two or more steps are listed one per line. A flag without `env` keeps its message, as does a required list flag or argument passed an empty value (`--tags ""`), which no variable or stored value can fill. A required exclusive group lists its visible members' variables.
    - A `defaults` hook may return `hints: { args?, flags? }`: other ways to provide a value it could not supply, each a string or an array of strings, written as a lowercase step such as `set "region" in acme.config.json` or `run "acme login"`. Core shows them only when a required argument or flag is still missing at validation, after the step for the flag's variables. Hints supply no value and leave `ctx.sources` unchanged.
  - **`@crustjs/config`:**
    - A required setting read through `config.flag()` that nothing sets now fails with its variables and its key in each file that may hold it, under `execute()`, `--json` and typed `run()` alike, as shown above.
    - The error from `config.get()` for a missing required setting uses the same steps, under `Missing setting "org" of acme. You can:`, and lists both files for a setting of the `both` group instead of only the user's.

- [#789](https://github.com/chenxin-yan/crust/pull/789) [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten Extension-owned definition keys and add inline Standard Schema validation for `prompts()`:
  
  - **`@crustjs/core`:**
    - `.owns({ args?, flags?, commands? })` scopes owned definition keys per surface, detects conflicting owners across Extensions (`duplicate-owner`) unless both opt into `shared: true`, and supports per-key validators (`invalid-owned-key`) that run from source and in `crust build` (stripped from built artifacts).
    - New `ValueFlagExtras` augmentation interface for keys valid only on value-taking flags (`boolean`, `count`, and `exclusive` flags reject them at compile time).
    - `ExtensionContext.bindText(input, { validate: true })` validates Standard Schemas on the supplied arguments and flags before committing them.
  - **`@crustjs/extensions/prompts`:** `prompts()` now validates Standard Schemas inline during `input()` prompts so users can fix invalid answers immediately, and rejects `prompt` on unsupported definitions (`count`, `exclusive` groups/members, repeatable/variadic lists without `choices`) during definition checks.
  - **`@crustjs/completion`:** `complete` now augments `ValueFlagExtras` (rejected on `boolean`, `count`, and `exclusive` flags at compile time) and validates definitions via `.owns()`.
  - **`@crustjs/config` & `@crustjs/mcp`:** scope `config` to flags (`shared: true`) and `mcp` to commands.

- [#794](https://github.com/chenxin-yan/crust/pull/794) [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `app.run()` and `app.at()` type-check faster: about 16% fewer type instantiations on a 100-command app that calls them. They now infer their types from the app they are called on, as `.flags()`, `.args()`, `.add()` and `.command()` do, so explicit type arguments are a compile error (`FIX_EXPLICIT_TYPE_ARGUMENTS`). Breaking for `app.run<["deploy"]>(…)`, `app.at<["deploy"]>(…)` and instantiation expressions such as `Awaited<ReturnType<typeof app.run<["deploy"]>>>`: drop the type arguments from calls, and write `ShapeRunOutcome<CommandShapeAt<(typeof app)["_types"]["shape"], ["deploy"]>>` to name a path's outcome type. Calls without type arguments are unchanged.

- [#881](https://github.com/chenxin-yan/crust/pull/881) [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a Standard Schema result of `{ issues: [] }` is a failure everywhere, as the Standard Schema specification defines it: only an absent or `undefined` `issues` is success. A schema that returns an empty `issues` list on success must return `{ value }` instead.
  
  - **`@crustjs/core`:** an argument or flag whose schema returns it fails with `VALIDATION` at `flags.<name>` (or `args.<name>`), and the action does not run. Before, the raw value reached the action. `bindText(..., { validate: true })` now refuses it too, and `parseValue()` and an `.output()` schema report it as one line, `Validation failed`.
  - **`@crustjs/utils`:** `normalizeStandardIssues([], prefix)` returns one issue, `{ message: "Validation failed", path }` at the prefix, instead of none.
  - **`@crustjs/prompts`:** a prompt whose `schema` returns it rejects the input with `Validation failed`. Before, the input was accepted.
  - **`@crustjs/store`:** a field whose schema returns it fails with the message `Validation failed` instead of an empty one.
  - **`@crustjs/env`:** a variable whose schema returns it is rejected. Before, its text was returned unvalidated.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A documentation section takes `literal: true` when its body is preformatted lines, such as commands to copy. Help prints it line by line as every section; a man page shows it as a literal display (`.Bd -literal -offset indent`), and generated skills and `--llms` as a fenced code block whose fence is longer than any run of backticks in the body, so no renderer reflows the lines or reads `# …` as a heading. A merged section is literal when any part is. `completion()`'s `Setup` section is literal and no longer limited to help, so man pages, skills and `--llms` show the line to add for each shell too. `@crustjs/utils/markdown` exports `markdownCodeBlock()`. A man page also reads a CRLF line ending in a body as one line break, where the CR used to become a space at the end of the line.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `formatDescription()` from `@crustjs/core/tooling` now takes the documented command or flag (or an object with any of its `description`, `default`, `choices`, `env` and `deprecated`; for an argument, its `description`, `default` and `choices`) and an optional annotation formatter, instead of six positional values: `formatDescription(flag.description, flag.default, flag.choices, dim, flag.env, flag.deprecated)` becomes `formatDescription(flag, dim)`. New for renderers: `DocumentationFlag.repeatable`, `true` for a `multiple` or a `count` flag, which says a flag can be given more than once, and `walkCommandDocumentation()`.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `jsonErrorDetails` from `@crustjs/utils/json` is now `errorDetails`, exported from `@crustjs/core`, and the registered symbol it names is `Symbol.for("crustjs.error.details")` instead of `Symbol.for("crustjs.json.errorDetails")`. Import `errorDetails` from `@crustjs/core` instead, or set the new symbol, on an error whose details `json()` should print; an error that sets the old symbol prints without them. `json()` reads, and `@crustjs/openapi`'s `ApiResponseError` sets, the new key.

### Patch Changes

- [#787](https://github.com/chenxin-yan/crust/pull/787) [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Help, generated docs and skills now list the `-<char>` spelling of a flag whose name or alias is a single character outside the Basic Multilingual Plane, such as `-🔥`. The parser already accepted it.

- [#787](https://github.com/chenxin-yan/crust/pull/787) [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - When two Contexts passed in one `.provide()` or `.use()` call own the same flag, the collision error now names the first Context instead of saying "of a Context".

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Context setup that reads its dependencies without awaiting them, for example by spreading `ctx`, no longer crashes the process with an unhandled rejection when one of those dependencies fails. Neither does an `onError` hook that reads a Context without awaiting it after a failure before the command runs.

- [#794](https://github.com/chenxin-yan/crust/pull/794) [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking a CLI built with `.flags()`, `.args()`, `.add()` and `.command()` costs TypeScript about 2% fewer type instantiations: `.add()` only works out which Contexts are available when an added command declares one, and plain flag records and command names are checked with fewer helper types.

- [#794](https://github.com/chenxin-yan/crust/pull/794) [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking `.flags()`, `.args()`, `.add()` and `.command()` calls costs about 3% fewer type instantiations on a 100-command app (7% with inline `.command()` children). Editors now show the builder these calls return as `Crust<…>` with the flags, arguments and commands it holds, instead of `AfterFlags<…>`, `AfterArgs<…>` or `AfterAdd<…>` over the builder they were called on.

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A flag that collides with a member of an exclusive group now names the group in the error, as in `collides with existing flag "all" of exclusive group "scope"`, instead of blaming "a Context".

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An empty argument where a subcommand is expected, as in `app ""`, now reports `Unknown command ""` instead of an unexpected positional argument.

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - When a boolean member of an exclusive flag group reads an environment variable that is not a boolean word, such as `ALL=maybe`, the error now says the value is not a boolean instead of reporting a conflict with another member set in the environment.

- [#885](https://github.com/chenxin-yan/crust/pull/885) [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI that extends no Extension is about 7 KB (12%) smaller minified: Core bundles the code that runs Extensions only into a CLI that uses one.

- [#795](https://github.com/chenxin-yan/crust/pull/795) [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A command run without a renderer Extension, or whose flags declare no `deprecated`, `required` or `requires`, now skips the work those need, so repeated `execute()` calls in one process are faster. Preparing a subcommand no longer copies it twice.

- [#861](https://github.com/chenxin-yan/crust/pull/861) [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A flag's `requires` no longer counts a repeatable flag given as an empty list, such as `--tags ""` with a `delimiter`, as present, matching how `required` already treats it.

- [#795](https://github.com/chenxin-yan/crust/pull/795) [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Routing no longer lists every subcommand name at each step, so a call into a CLI with many commands is faster.

- [#829](https://github.com/chenxin-yan/crust/pull/829) [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI evaluates an Extension's `.sections()` callback when a command's documentation is first read (`--help`, `ctx.rootCommand`, `app.snapshot()`), not on every run. An ordinary command no longer pays for a section that reads files: with `skills()` and 31 packaged skills, a run read every `SKILL.md` before and reads none now. From source the callback still runs when the app prepares, so a mistake in a section shows at once, and `crust build` evaluates every section as before.

- [#828](https://github.com/chenxin-yan/crust/pull/828) [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` prints one line per step with what it took, and the command tree of each bin.
  
  ```text
  crust build  my-cli 1.4.0 · bun binary · 2 targets
  
  ✓ Type check   typescript 7.0.2 (tsc --noEmit)                          134 ms
  ✓ Compiler     bun 1.4.4 (/usr/local/bin/bun) · bytecode                  8 ms
  ✓ Snapshot     my-cli · crust:man 11 files · crust:skills 13 files       65 ms
  ✓ Compile      linux-x64     .crust/linux-x64/bin/my-cli-bun-linux-x64  111.2 MB  300 ms
  ✓ Compile      darwin-arm64  .crust/darwin-arm64/bin/my-cli-bun-darwin-arm64  91.2 MB  495 ms
  
  Commands · my-cli
  ┌ ○ deploy       src/commands/deploy.ts
  ├ ● logs         src/commands/logs.ts
  ├ ○ db           src/commands/db.ts
  │ └ ○ migrate    src/commands/db/migrate.ts
  └ · skills       crust:skills
  
  ○ lazy (loaded on use)   ● eager (loaded at startup)   · not checked
  
  Kept eager
    src/commands/logs.ts  runs code as it loads (const started)
  
  ✓ Staged 3 packages in .crust/ (root, linux-x64, darwin-arm64) · 1.2 s
  ```
  
  - Every command is listed with the file that defines it and whether it loads on use or at startup. A command the build did not check is marked `·`: one an Extension adds, named with the Extension's id, or one whose file the build cannot place. Commands with the same name in different groups are told apart.
  - Which command modules load on use is decided once per bin and shown in its tree, not under the first target. A `Commands` line says what the check found when there is no tree: one reason keeps every module eager, or the CLI has no subcommands.
  - Outputs are shown by their path from the project, with their size and build time. A runtime package's line says `code cache on` or `bytecode on`, or that it is off and why.
  - Several reasons a command module stays eager are shorter, such as `runs code as it loads (const started)`; the build guide explains each rule.
  - **Breaking** for scripts that read this output: the `Runtime:`, `Artifact:`, `Type check:`, `Compiler:`, `Staging …`, `Kept eager:`, `Lazy commands:`, `Code cache:`, `Bytecode:` and `Manifest:` lines are gone. `build()` returns the same result, and `.crust/manifest.json` is where it was.

- [#777](https://github.com/chenxin-yan/crust/pull/777) [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Building a `COMMAND_NOT_FOUND` `CrustError` no longer throws a `TypeError` when its details are a proxy that refuses to have `parentCommand` hidden. The details are kept as given, as frozen details already were.

- [#783](https://github.com/chenxin-yan/crust/pull/783) [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI that uses an Extension no longer carries the list of keys `.owns()` refuses, or the scan over it. Source runs and `crust build` still check them.

- [#778](https://github.com/chenxin-yan/crust/pull/778) [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.
  
  `canPrompt()` without injected streams now asks file descriptors 0 and 2 as well as `process.stdin` and `process.stderr`, and reports a terminal only when both checks do. Replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, therefore no longer makes it report a terminal when either descriptor is redirected; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.

- [#783](https://github.com/chenxin-yan/crust/pull/783) [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI no longer carries the check that rejects an `undefined` flag definition. TypeScript reports it, and source runs and `crust build` still throw it.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0

## 0.7.0

### Minor Changes

- [#768](https://github.com/chenxin-yan/crust/pull/768) [`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.
  
  - `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
  - An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.
  
  **Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on a `COMMAND_NOT_FOUND` `CrustError`: the constructor hides it on the details it is given. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.
  
  **Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.
  
  **Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.
  
  `@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.

- [#717](https://github.com/chenxin-yan/crust/pull/717) [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `artifactPath()` run from source resolves a path under a `crust.include` folder to that folder in the project, so templates and other shipped files are found before the first build and edits show up without rebuilding. Extension build artifacts, such as `skills`, still come from the last `crust build`.
  
  **Behavior change:** from source, `artifactPath("templates")` with `"crust": { "include": ["templates"] }` returns `<project>/templates` instead of `<project>/.crust/root/templates`.

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `artifactPath(path)` replaces `resolveArtifactDir(name)` and accepts a path below a shipped directory, so files shipped with your CLI no longer need a `join`.
  
  ```ts
  import { artifactPath } from "@crustjs/core";
  
  const template = artifactPath("templates/base");
  const schema = readFileSync(artifactPath("data/schema.json"), "utf8");
  ```
  
  The path starts with an Extension artifact or `crust.include` directory name. An absolute path, an empty, `.`, or `..` segment, or a segment starting with a drive such as `D:` throws.
  
  `loadPackagedSkills()` reads the skills shipped with the CLI when called without a directory.
  
  **Behavior change:** `resolveArtifactDir()` is removed from `@crustjs/core`. Rename each call to `artifactPath()`; a single directory name works as before.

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

- [#762](https://github.com/chenxin-yan/crust/pull/762) [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A command path is typed as never empty: `ExtensionContext.commandPath`, the result of `ctx.commandPathOf()`, and `ParsedCommandArgv.path` are `readonly [string, ...Array<string>]` instead of `ReadonlyArray<string>`, so the root's name reads as `ctx.commandPath[0]` without a non-null assertion under `noUncheckedIndexedAccess`. **Breaking (types only):** code that builds one of these values itself, such as a test double of an `ExtensionContext`, must give at least the root's name.

- [#762](https://github.com/chenxin-yan/crust/pull/762) [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CommandValues` names the argument or flag values, by name, of a command whose definitions are known only at run time: `Readonly<Record<string, unknown>>`, since a `parse` function or a Standard Schema can return any value. `ParsedCommandArgv.args` and `.flags` and the `values` of `parseCommandInput()` (`@crustjs/core/tooling`) use it; the types are unchanged.

- [#714](https://github.com/chenxin-yan/crust/pull/714) [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each rule about a CLI's definition is now checked once: by TypeScript, or by Core when the CLI runs from source and when `crust build` takes its snapshot. A built CLI no longer carries or runs the runtime checks: `crust build` compiles them out of the artifacts it bundles.
  
  - TypeScript checks types and structure: unknown keys, a `default` within literal `choices`, the argument list (unique names, the position of `variadic` arguments), a schema's input, a synchronous `parse`, Context dependencies, an `env` binding that is an object, `delimiter` only with `multiple`, and a section with a nonempty `only` or `except` but not both. Nothing checks these at runtime any more.
  - Core checks names, spellings, and the assembled tree: blank, reserved, or malformed names and spellings, the `no-` prefix, integer-like flag names, one-character `short`s, empty `env` names and delimiters, section text, and every collision (flags, aliases, sibling commands, Extension commands, section titles, a second `renderer` or `noAction`). These throw a `DEFINITION` error from source (`bun`, `node`, tests), and fail `crust build`.
  - Registering an Extension id again with a flag or command of the same name but a different definition now compiles, and the types take the later registration's definition, as the runtime does, also when both are passed to one `.extend()` call (a command both contribute is then typed as either result). An app command keeps its own type when a later registration removes the Extension command that collided with it.
  
  ```ts
  new Crust("cli").flags({
    out: { type: "string", short: "o" },
    open: { type: "boolean", short: "o" },
  });
  // Before: a compile error. Now it compiles, and running it from source or `crust build` throws:
  // Flag "open" collides with existing flag "out" on command "cli"
  ```
  
  **Breaking changes:**
  
  - A collision or a malformed name or spelling is no longer a compile error (the `FIX_ALIAS_COLLISION`, `FIX_COMMAND_COLLISION`, `FIX_SPELLING_SHAPE`, `FIX_EMPTY_SPELLING`, `FIX_EMPTY_NAME`, `FIX_NO_PREFIX`, `FIX_NAME_SHAPE`, `FIX_ALIAS_SHAPE`, `FIX_RESERVED_NAME`, `FIX_RESERVED_SPELLING`, `FIX_SHORT_LENGTH`, `FIX_INTEGER_LIKE_NAME`, `FIX_EMPTY_ENV`, `FIX_EMPTY_DELIMITER`, `FIX_SECTION_TEXT`, `FIX_SECTION_AUDIENCE`, and `FIX_EXTENSION_ID` brands are removed). Run the CLI or its tests, or `crust build`, to find them. `crust build --no-validate` skips them.
  - A default outside `choices`, a variadic or `afterDoubleDash` argument that is not last, a repeated argument name, a `delimiter` without `multiple`, a malformed `env` binding, an async `parse`, and `.extend()` inside a command recipe no longer throw at runtime: they are TypeScript errors only. The `DEFINITION` reasons `default-outside-choices`, `variadic-position`, `after-double-dash-position`, `duplicate-arg`, `delimiter-without-multiple`, `invalid-env`, and `nested-command-extension` are removed.
  - A definition must be the same on every run: one that varies with the platform or the environment is checked as it is on the build machine. A name built from runtime data, such as a user-configured alias, is input your CLI must validate.
  - `Crust` and `CommandDefinitionBuilder` lose their `Sibs` and `Sp` type parameters, and `CommandDefinition` its `Spellings` parameter: `CommandDefinitionBuilder<{}, [], {}, never, never>` becomes `CommandDefinitionBuilder<{}, []>`.
  - A section's `only` and `except` take a nonempty tuple wherever sections are written (`new Crust()`, `defineCommand()`, a Context's and an Extension's `.sections()`), as `CommandSectionInput` already did: an array typed `string[]` no longer compiles, so write a literal, or use `as const` or a `[string, ...string[]]` annotation.
  - `@crustjs/env`: `defineEnv()` no longer throws for a flag-only key such as `short`; it stays a type error.
  - `@crustjs/config`: `.flags()` no longer reports a setting's flag spelling or collision at compile time (`FIX_FLAG_SPELLING`); Core reports it from source and in `crust build`.
  - `@crustjs/openapi`: `defineApi()`'s check of `spec` runs from source and in `crust build`, not in a built CLI.

- [#762](https://github.com/chenxin-yan/crust/pull/762) [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each `CommandDocumentation` entry from `buildCommandDocumentation()` (`@crustjs/core/tooling`) holds the Command Snapshot it documents as `snapshot`. A renderer that walks `children` reads a child's snapshot from the child instead of finding it again in its parent's `subCommands`. The field is not enumerable: `JSON.stringify`, a spread, or an enumerable deep comparison of an entry shows what it showed before, so serializing documentation never reaches hidden commands or builds a lazy one.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a repeatable flag with a `delimiter` given only empty text on the command line, such as `--filter ""`, is now an empty list (`[]`) instead of counting as omitted. It used to give the flag's `default`, or nothing when it has none, so "filter to nothing" meant "filter to everything". A required flag still needs a value, and an environment variable left with no value after splitting still counts as unset.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** an empty array in structured input is an empty list. For a variadic argument or a `multiple` flag, `[]` given to `run()`, to `bindInput()` or `bindText()`, through `--input`, or as an MCP tool argument is now a supplied value: the default does not apply and the environment variable is not read. It used to count as not given, so `run([], { flags: { filter: [] } })` filtered by the default. Leave the key out (or set it to `undefined`) for "not given". A required list given `[]` fails with `Missing required flag "--filter"` (or `Missing required argument`), the error `--filter ""` gives on the command line.
  
  With `prompts()` from `@crustjs/prompts/extension`, an empty pick in a list question therefore binds `[]`: the action gets an empty list where it used to get `undefined`, or the default when every preselected default was deselected.

- [#718](https://github.com/chenxin-yan/crust/pull/718) [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An invocation now owns one exit code, and a Command Action can choose it. **Breaking:** usage errors exit 2, and `process.exitCode = n` inside an action or hook no longer changes the exit status.
  
  - `exitCode(n)` on the action context sets the code `execute()` ends with when the action completes. The action carries on, and the last call wins; `return` or `throw` to stop early.
  - A thrown value with a non-zero integer `exitCode` property exits with it, so a child process error passes its status through. Any other failure exits 1.
  - `PARSE`, `VALIDATION`, and `COMMAND_NOT_FOUND` errors exit 2 instead of 1, as `grep`, `rg`, and argparse do, so scripts can tell "called wrong" from "the work failed".
  - `execute()` resolves to the code and assigns `process.exitCode` once at the end. It does not take the exit code from `process.exitCode`, so a value an action or `onError` hook assigns is overwritten. Cancellation still exits 130 (143 after `SIGTERM`).
  - `run()` outcomes carry a readonly `exitCode`: the code `execute()` would end with. `captureExecute().exitCode` and `runInteractive()` reflect every case. **Breaking:** a `RunOutcome` built by hand (for example one passed to `@crustjs/mcp`'s `toolResultFromOutcome`) must now include `exitCode`.
  
  ```ts
  new Crust("search")
    .args({ name: "pattern", type: "string", required: true })
    .action(({ args, stdout, exitCode }) => {
      const found = lines.filter((line) => line.includes(args.pattern));
      for (const line of found) stdout(line);
      if (found.length === 0) exitCode(1);
    });
  // Before: `process.exitCode = 1` in the action, invisible to `execute()` and tests.
  // `search` with no pattern: before exit 1, now exit 2.
  ```

- [#743](https://github.com/chenxin-yan/crust/pull/743) [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** an Extension's id is the string passed to `defineExtension()`. `defineExtensionId()` and the `ExtensionId` type are removed.
  
  - Replace `defineExtension(defineExtensionId("acme:preview"))` with `defineExtension("acme:preview")`, and drop the `defineExtensionId` import. The literal id is still inferred, so a later registration of the same id still removes the earlier one's flags from the types. A blank or untrimmed id throws the same `DEFINITION` error (`empty-id`), now from `defineExtension()`.
  - Where a type said `ExtensionId`, it says `string`: `outcome.by`, `command.extension` and `flag.extension` in snapshots, the build report's ids, and section audiences.
  - `sectionsFor()` and `visibleSectionsFor()` from `@crustjs/core/tooling` accept an Extension as well as an id, as `only` and `except` do. An Extension can name itself in its own hook: `visibleSectionsFor(snapshot, webDocs)` inside `webDocs`'s own `.build()`. An audience id given as a string must be non-empty and trimmed, as an Extension's id is.
  - Refer to an Extension by the Extension itself, not a separate id variable: `only: [help]`, `outcome.by === help.id`.
  - `@crustjs/mcp`: **Breaking:** the `MCP` id constant is no longer exported; use `mcp.id`.
  
  See [Extensions](https://crustjs.com/docs/guide/extensions#ids-and-builders).

- [#727](https://github.com/chenxin-yan/crust/pull/727) [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Packages can own keys on definitions, Extensions can bind text as the command line converts it, and an action can run another command of its app. See [Own a definition key](https://crustjs.com/docs/guide/extensions#own-a-definition-key) and [Bind values](https://crustjs.com/docs/guide/extensions#bind-values). **Breaking:** `bindInput` calls add up instead of re-binding against the original input.
  
  - New exported interfaces `ArgExtras`, `FlagExtras`, and `CommandExtras`, which argument definitions, flag definitions, and command metadata extend, as do `ArgSnapshot`, `FlagSnapshot`, and `CommandSnapshot.meta`. A package adds an optional key with `declare module "@crustjs/core" { interface FlagExtras { hint?: string } }`; the key is typed in every file of the app once any file imports the package, and stays an unknown-key compile error without it. Snapshots pass such keys through unchanged, so the Extension reads them typed.
  - New `.owns(...keys)` on `defineExtension()`: the keys the Extension owns. It refuses `toJSON`, `inputSchema`, `extension`, and `inherited` with a `DEFINITION` error (`reserved-name`). A definition that sets a key no installed Extension owns is a `DEFINITION` error (`unowned-key`) from source and in `crust build`.
  - New `ctx.bindText({ args, flags })` on the Extension context: binds text, such as a prompt's answer, converted exactly as the same word on the command line (`type`, `choices`, a custom `parse`, a repeatable flag's `delimiter`), and a bad value throws the command line's own `PARSE` error. `bindInput` stays for typed values.
  - **Breaking:** `bindInput` and `bindText` calls add to earlier bindings, so two Extensions that bind no longer undo each other: a key bound again takes the later value, and keys a call leaves out keep theirs. Before, each call re-bound against the original input and the last call won.
  - New `runCommand(path, input?, options?)` on the action context: runs a command of the same app as `app.run()` does, as a fresh invocation with its own Contexts and captured output, cancelled with the caller unless given its own `signal`. It resolves to the `RunOutcome` and never throws.

- [#722](https://github.com/chenxin-yan/crust/pull/722) [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The command that runs reads every flag, wherever it was typed, and a command without an action checks its input. See [Commands](https://crustjs.com/docs/guide/commands#how-a-command-line-is-routed). **Breaking:** a flag reused by a subcommand with a different shape is a definition error, a bare group without `help()` exits 2, and an unknown word under a command whose action declares no arguments is `Unknown command`.
  
  - A flag typed before a subcommand name is read by the subcommand, even when it means something else there: `app -c prod cp` is `app cp -c prod`. A flag the running command doesn't know is the same `Unknown flag` error on either side of the subcommand name; the `flag-not-forwardable` reason is removed. A subcommand flag that reuses a root-only Extension flag's spelling follows the same rule: under `version()`, a subcommand's `--version` must be a boolean.
  - A flag only a subcommand knows, typed before its name, is still an error, now with a hint: `Unknown flag "--force"; flags of subcommand "rm" go after its name`.
  - New definition check (`flag-shape-mismatch`): a subcommand may reuse an ancestor's flag spelling only if both take a value or neither does. It runs from source and in `crust build`, and is left out of built CLIs.
  - A command without an action validates its flags and arguments before a `noAction` hook, such as `help()`'s, runs: `app --level bogus` is a usage error instead of help with exit 0. A group with nothing typed after its name still shows help even when a required flag is unset. Without a `noAction` hook, a command with subcommands run bare fails with `Missing command. Available: …` (`VALIDATION`, exit 2) instead of exiting 0.
  - A command with subcommands whose action declares no arguments reports a word that names no subcommand as `Unknown command` (`COMMAND_NOT_FOUND`, so `didYouMean()` suggests one), not `Unexpected positional argument`.
  - New `unknownCommand(command, name)` builds the `COMMAND_NOT_FOUND` error Core raises, so an action that takes any word can decline one.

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

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `.group()` block must return the group builder it received or one its calls returned. A block that returns any other value, such as a group builder kept from another block (of the same app or another one) or a `Proxy` of one, throws a `DEFINITION` error with the new reason `foreign-group-handle`. Before, a look-alike threw a `TypeError` and a builder from another block was accepted, so `.group()` returned that block's builder. Like the other run-time definition errors, it is raised wherever the CLI runs.

- [#728](https://github.com/chenxin-yan/crust/pull/728) [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands and flags carry more documentation for help and the other generated docs. See [Group commands and flags in help](https://crustjs.com/docs/guide/commands#group-commands-and-flags-in-help).
  
  - `examples: string[]` on a command's config and the root metadata: example command lines, listed right after the usage line.
  - `valueName` on a flag that takes a value names it in docs: `--memory <bytes>`. On a `boolean`, `count`, or exclusive-group flag it is a compile error.
  - `defineConfig()` settings take `valueName` too.
  - `.group(title, block)` lists the commands (`g.add()`, `g.command()`) or the flags (`g.flags()`) a block registers under a heading. The first call decides the kind; the other kind is a compile error, and blocks do not nest. A group changes documentation only; the snapshot records it in `CommandSnapshot.groups`.
  - `FlagSnapshot.inherited` marks the flags a command does not declare itself (Context-owned and recursive Extension flags; a root-only Extension flag such as `--version` counts as the root's own), and `FlagSnapshot.valueName` carries the value name.
  - A schema-backed argument or flag whose schema rejects a missing value is `required: true` in the snapshot, so help, skills, the `--llms` index, and MCP tool inputs show it as required. The documentation model reads a schema's `enum` and `default` as its choices and default, and no longer shows an empty list default as `[default: ]`. Completion now offers a flag's schema `enum` too, and a member its scripts cannot hold fails the script generation, as a `choices` value does.
  - **Breaking:** `buildCommandDocumentation()` lists flags in help order (the command's own, then its flag groups, then the inherited ones) and children by group. `DocumentationFlag` gains `valueName`, `heading`, and `inherited`; `CommandDocumentation` gains `heading` and `examples`.

- [#746](https://github.com/chenxin-yan/crust/pull/746) [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each Extension hook has one job, so the `.extend()` order of Extensions rarely matters.
  
  - New `.defaults(fn)` hook for values from somewhere other than the run, such as a config file or the last run. It returns `{ args?, flags? }` by name, as text typed on the command line (a number or boolean is taken as its text). It runs only when the Command Action will, after every `setup` and before every `preRun`, also under typed `run()` and MCP. Core keeps only the names the command takes that have no value yet or only their default, so the command line, an environment variable, typed `run()` input, anything bound in `setup`, and an Extension listed earlier all win; a dropped value is never converted. The rest is converted as `bindText` converts it and reports `bound`. The `ExtensionDefaults` type names what it returns.
  - **Breaking:** `onError` returns the function that prints the failure instead of `true`. Core calls every Extension's `onError` first, so each sees the failure and may add to it, then calls the first function returned; that Extension is the outcome's `by`. When the returned function throws, the failure renders as if no hook had printed it.
  - `preRun` may return a function, which runs once every `preRun` returned without throwing, in `.extend()` order and before validation. Asking a question this way lets every check refuse the run before anything is asked.
  - During `crust build`, every build hook receives the same snapshot, taken before the first one runs; section callbacks are no longer evaluated again after each hook.
  
  See [Hooks](https://crustjs.com/docs/guide/extensions#hooks).

- [#762](https://github.com/chenxin-yan/crust/pull/762) [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `.output()` accepts a Standard Typed declaration: an object whose `~standard` has `version` and `vendor` (and optionally Standard JSON Schema `jsonSchema` converters) but no `validate`. It declares the result's type, and its JSON Schema when it has converters, without validating the result: TypeScript's check of the action's completed result (awaited, or an async generator's `return` value) is the only check, and the result is returned as the action gave it. A declaration transforms nothing, so its input and output types must be the same, a union with a member that has no `validate` is rejected, and until an action is registered the result is typed `unknown` (a leaf without an action completes with `undefined`). A schema with `validate` behaves as before; `.output()` accepts a `validate` only as a validator. `declareOutput<T>(jsonSchema?)`, exported from `@crustjs/core`, builds one: `.output(declareOutput<Report>())` declares the result's type, and with a JSON Schema the command publishes it as its output schema. A command that returns data it already typed no longer needs a pass-through schema whose `validate` asserts its input to that type. See [`.output(schema)`](https://crustjs.com/docs/api/crust#outputschema).
  
  `@crustjs/utils/schema` exports `StandardTyped<Input, Output>` (`StandardTypedV1` of `@standard-schema/spec` v1.1.0), and `InferInput` and `InferOutput` accept it: `InferOutput` of a declaration without `types` or `validate` is `unknown`. `standardJsonSchema()` from `@crustjs/core/tooling` accepts a declaration too.

- [#719](https://github.com/chenxin-yan/crust/pull/719) [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A failed write to stdout now throws from `stdout()` instead of vanishing, and `signal.reason.cause` names what cancelled a run. **Breaking:** `app > /dev/full` exits 1, and `app | head` exits 141 for the writer.
  
  - When the reader of stdout goes away (`app | head -1`), `stdout()` throws an `AbortError` and aborts the invocation's `signal` with it. Nothing prints, and the run exits 141 (128 + `SIGPIPE`) whatever the action did, so a streaming action that watches `signal` stops instead of running on. Under `set -o pipefail` the pipeline reports 141, as it does for `yes | head -1`.
  - Any other failed write to stdout, such as `ENOSPC` on a full disk, throws the system error: the run fails with `Error: ENOSPC: no space left on device, write` and exit 1, as `ls` and `jq` do. Before, the write was dropped and the run exited 0.
  - `@crustjs/openapi`'s binary response bodies follow the same rules.
  - A failed write to stderr is still ignored.
  - `signal.reason.cause` is `"SIGINT"`, `"SIGTERM"`, or `"SIGPIPE"`, so code that forwards the signal to a child no longer reads the English message.
  - This applies to the default output on macOS and Linux; Windows keeps the stream writer, which never throws.
  
  ```ts
  await new Crust("follow")
  	.action(async ({ stdout, signal }) => {
  		for (let n = 0; !signal.aborted; n++) {
  			stdout(`line ${n}`);
  			await new Promise((resolve) => setTimeout(resolve, 10));
  		}
  	})
  	.execute();
  // `follow | head -1`: before, printed `line 0` and hung until killed; now it ends at once with 141.
  ```

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ParsedCommandArgv`, what `ctx.parseCommandArgv(path, argv)` resolves to, also carries the parsed command's snapshot as `command`, from the same projection as `ctx.command`: projected when first read, its children built only when read. An Extension no longer walks `ctx.rootCommand` along the path to find it.

- [#695](https://github.com/chenxin-yan/crust/pull/695) [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension hooks can parse argv for another command. `await ctx.parseCommandArgv(["my-cli", "db", "migrate"], ["--to", "3"])` resolves to the command's canonical `path` and the `args` and `flags` its action would receive (argv, environment fallbacks, defaults, required checks, and Standard Schemas), without running any hook, Context setup, or action, and building only the commands on the path; a new `ParsedCommandArgv` type is exported.

- [#761](https://github.com/chenxin-yan/crust/pull/761) [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `Crust` builder no longer has public `_node`, `_ancestorOwnedFlags` or `_clone` members, so they no longer show up in autocomplete or in the published types. The builder's run-time state is held in TypeScript `private` members instead: the instance members `node`, `lineage`, `clone` and `addDefinitions`, and the static methods `materialize` and `runAt`.
  
  These members are private in the types only. JavaScript can still read them at run time, but they are not API and can change in any release.
  
  **Behavior change:** code that read `builder._node` or called `builder._clone()` no longer compiles. At run time `_node` reads `undefined` and `_clone()` throws. A subclass of `Crust` that declares an instance member named `node`, `lineage`, `clone` or `addDefinitions` gets a TypeScript error, and at run time its member replaces the builder's own. A subclass's static `materialize` or `runAt` gets a TypeScript error too, but Core calls `Crust.materialize` and `Crust.runAt` directly, so a subclass's statics never replace them. An instance method named `materialize` or `runAt` is unaffected.
  
  **Type change:** the recipe a command definition holds internally must now return a recipe builder (`CommandRecipeResult`); a record of a builder's run-time fields no longer satisfies `AnyCommandDefinition`.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The root command's metadata takes the keys packages add through `CommandExtras`, as every other command does: `new Crust("my-cli", { mcp: { readOnlyHint: true } })` compiles once `@crustjs/mcp` is in the project. `RootCommandMeta` is now an interface that extends `CommandExtras`. On the root, `mcp: false` keeps every command out of the tools, and hints become the root tool's annotations. A root key no installed Extension owns is a `DEFINITION` error (`unowned-key`) from source and in `crust build`, as on any command.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `run()` and the action's `runCommand()` capture output exactly as written. `RunOutcome.stdout` and `.stderr` no longer drop a final newline, so `stdout("done")` captures `"done\n"`, as `captureExecute()` already does: one rule for every capture. Compare `outcome.stdout` against text that ends in the newline, such as `"done\n"`. An MCP tool's text content is the captured output as it is, so a text result or stderr block now ends in its newline.

- [#677](https://github.com/chenxin-yan/crust/pull/677) [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Flags can take a structured value checked by a schema. `body: { type: "json", schema: z.object({ name: z.string() }) }` parses `--body '{"name":"ada"}'` (or its `env` value) as JSON and hands the schema the parsed value; `run()`, `--input`, and MCP pass the JSON value itself, and anything that is not JSON data (a `Date`, a bigint, a `URL`) is a `PARSE` error. `ctx.flags.body` is the schema's output, typed `run()` input takes the schema's input, and a schema issue is a `VALIDATION` error naming the flag. The schema's input JSON Schema becomes the flag's command input property (`CommandInputPropertySchema` now types any JSON Schema `type` and `enum`), so the `schema` command and MCP `tools/list` show the shape and an agent sends an object. The schema's input must accept JSON data: `z.date()` or `z.bigint()` on a `json` flag is a TypeScript error (`FIX_SCHEMA_INPUT`). A `json` schema flag takes one value; `multiple` is not supported.

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A validated `CommandSection`'s `only` or `except` (on snapshot `meta.sections`) is typed `ReadonlyArray<string>` instead of a nonempty tuple. `CommandSectionInput` still requires a nonempty list, but an empty list from untyped input is kept as given, so the nonempty output type was not true. **Breaking (types only):** code that reads `section.only[0]` as a `string` must handle `undefined`.

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CommandSnapshot`'s optional `outputSchema`, `output`, `extension`, and `groups` fields are typed `| undefined`. A pending child in an invocation snapshot has every field as a key, so an optional field the command lacks holds `undefined` instead of being absent; the types now say so under `exactOptionalPropertyTypes`. Reading a field is unchanged.

- [#753](https://github.com/chenxin-yan/crust/pull/753) [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighter runtime checks and type contracts in core.
  
  - `.flags()` on a command, Context, or Extension rejects a key whose definition is `undefined` with a `DEFINITION` error (`reason: "invalid-flags"`) instead of failing with a `TypeError`. Omit the key to leave a flag out.
  - JSON Schema values are typed as JSON: `standardJsonSchema()` returns `JsonObject | undefined`, a snapshot's `inputSchema` and `outputSchema` are `Readonly<JsonObject>`, and `CommandInputPropertySchema` keywords (including `default`) are `JsonValue`. A schema whose JSON Schema root is not an object now counts as producing no JSON Schema.
  - Compile-time brands such as `LocalValueBrand` (from `@crustjs/core/tooling`) are `unknown` when a definition is valid, instead of `{}`, so intersecting a parameter with a brand leaves its type unchanged. Type parameters that start empty, such as the flags and Contexts of a new `Crust`, use the empty record `NoKeys`, now exported from `@crustjs/core` for code that spells such a state; it is the same type as `{}`.
  - `AnyCommandDefinition` is exported: any command definition, whatever its name, aliases, input shape, and Context dependencies. Use it in place of `CommandDefinition<any, any, any, any>` to hold or pass definitions; `ExtensionContext.commandPathOf()` and Extension `.add()` take it.
  - `AnyContextFactory` and `AnyContextInstance` are interfaces of what every factory and instance holds instead of instantiations with `any`. A value typed `AnyContextFactory` can no longer be called (its options are unknown) or make a double with `.of()` (its value type is unknown, so a wrong value would reach a typed action); its `contextName` still works. Keep the factory's own type to call it or use `.of()`, and narrow a union of factories to one factory first.

- [#726](https://github.com/chenxin-yan/crust/pull/726) [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Types that match what runs, test doubles that fit where the real Context goes, and `{ provide }` to swap a Context for one invocation. See [Replace a Context in tests](https://crustjs.com/docs/guide/contexts#replace-a-context-in-tests). **Breaking:** an `async` action that returns a generator no longer streams, hook `flags` lose their catch-all index signature, a callback reads only the Contexts its `.use()` names, `.as(name)` drops the original's aliases, and an `api --paginate --json` call of `@crustjs/openapi` prints one array.
  
  - **Breaking:** an action streams events only when it returns an async generator, as an `async function*` does, and its type says so. Any other value, including a promise of a generator or another async iterable, is its result and is never drained. Write `async () => watch()` as `async function* () { return yield* watch(); }`.
  - An async `onEvent` is awaited: the action resumes once its promise resolves, and a rejection fails the invocation.
  - `factory.of(value)` is assignable wherever the factory's instance is (`ReturnType<typeof engine>`), and demands nothing: `new Crust("mono").provide(workspace.of(fake)).add(list)` no longer asks for the Contexts the real `workspace` setup reads, at compile time or when the app prepares.
  - New `provide` option on `run()`, `execute()`, and `@crustjs/testing`'s `captureExecute()` and `runInteractive()`: Context instances that replace the same-name Contexts for that invocation, wherever they are provided (the root, an Extension, or a command), `app.run(["ps"], {}, { provide: [engine.of(fakeEngine)] })`. A replacement owns the same flags as the Context it replaces. It takes any Context instance, `readonly AnyContextInstance[]`: `.of(value)` already types the double by its factory. A name nothing provides is ignored.
  - **Breaking:** an action or hook reads only the Contexts its `.use()` names, which are those it demands: after `.use(db)`, `ctx.config` is a compile error even though `db`'s setup uses `config`. Write `.use(db, config)`, which demands `config` too. `UsedContexts` is those named Contexts, and `@crustjs/openapi`'s callbacks, `.auth()` included, read only the Contexts of the factories `.use()` names.
  - **Breaking:** hook `ctx.flags` types the flags the Extension owns and those of the Contexts its hooks `.use()`, each possibly `undefined`; the catch-all index signature is gone, so a typo is a compile error. Read another command's flag with a cast. In `onError` every flag is optional.
  - `setup`, `renderer`, flag handlers, and `preRun` leave out of `ctx` the Contexts that own flags or use one that does, since reading them there rejects unless their setup catches the failure.
  - Inline `.command()` children, at any depth, see the recursive Extension flags registered before them in their action's `flags` type.
  - A required `multiple` flag without a default is `[T, ...T[]]` in the action and in typed input, like a required variadic argument. Typed input takes readonly arrays for `multiple` flags and variadic arguments.
  - A `choices` list built at runtime (`readonly Template[]`) types the input as its element type instead of rejecting every value.
  - An alias list known only at runtime no longer opens every typed path to any string; such aliases are no typed path, so use the command's name.
  - **Breaking:** `definition.as(name)` returns the copy without the original's aliases.
  - Registering a literal Extension id again in a later `.extend()` call removes the flags only the earlier registration contributed from every typed view, as the runtime does. `defineExtension("acme:preview")` keeps the literal id.
  - `InferFlags` and `InferArgs` are exported.
  - Clearer diagnostics: `.use()` on an app says to `.provide()`; `parse` on a non-string flag says it is for string flags; a missing Context mentions `.extend()`ing the Extension that provides it; a flag collision names the Context or Extension that owns each flag (`Flag "conn" of Context "cache" collides with existing flag "conn" of Context "db" on command "sub"`); and the published `.d.ts` files keep readable type names instead of one-letter aliases.
  - `@crustjs/openapi`: **Breaking:** `api <path> --paginate --json` prints every page body in one JSON array, like `gh api --paginate --slurp`, instead of NDJSON events.

- [#710](https://github.com/chenxin-yan/crust/pull/710) [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A property a definition doesn't have is now a compile error (`FIX_UNKNOWN_PROPERTY`) in `.flags()`, `.args()`, `defineFlag()`, `defineArg()`, a Context's or Extension's `.flags()`, and a command's config. A misspelled key such as `requried` or `chocies` used to compile and be ignored.
  
  A misspelled key set to `undefined` is rejected too, and `.args()` now checks every branch of a conditional argument tuple, so a typo or a misplaced variadic in one branch no longer compiles.
  
  ```ts
  defineFlag({ type: "string", requried: true });
  //                           ~~~~~~~~ Unknown property "requried"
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

- [#734](https://github.com/chenxin-yan/crust/pull/734) [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** under typed `run()` and the action's `runCommand()`, `stdin` is empty, with `isTTY` false, unless the caller passes the new `stdin` option, text or bytes as `captureExecute()` takes: `app.run(["sort"], {}, { stdin: "b\na\n" })`. It used to be the process's stdin, so a command that read stdin under `run()` made a test wait on the test runner's stdin, and a command an MCP client called as a tool failed with `stdin is in use by another reader`; it now reads no input. A read without the option does not throw, so a command that reads stdin only when something was piped keeps working.

- [#721](https://github.com/chenxin-yan/crust/pull/721) [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute()` and `runInteractive()` both take argv, run it through `execute()`, and resolve to `{ stdout, stderr, exitCode }`. Their `env` option replaces the whole process environment for the run. See [Testing](https://crustjs.com/docs/guide/testing). **Breaking:** `runInteractive(app, argv, options)` replaces `runInteractive(app, path, input, options)`, captured text keeps its final newline, `env` replaces `process.env` instead of feeding flags' `env` fallbacks, and core's `run()` and `execute()` no longer take an `env` option.
  
  - `runInteractive(app, argv, options)` runs argv on a fake terminal, as a user types it. `done` resolves to `{ stdout, stderr, exitCode }` and never rejects: a failure is its rendered error and exit code. For a typed result, call `app.run(path, input)`.
  - The handle gains `resize(columns, rows)`, which resizes the terminal and emits `resize`, and `cancel()`, which cancels the run as Ctrl-C does (exit code 130). A `waitFor()` that times out cancels the run too, so a failing test does not leave the environment replaced. `keys()` takes named keys and `ctrl+<letter>` only, so `keys("entr")` is a compile error instead of a run-time throw.
  - Captured `stdout` and `stderr` are exactly what was written: `stdout("a")` captures `"a\n"`.
  - `env` replaces `process.env` for the run and restores it afterwards, so settings, config and state directories, app code reading `process.env`, and child processes read only these variables too. `{}` is an empty environment, `{ ...process.env, NAME: "value" }` changes one variable, and an `undefined` value is left out. The new `cwd` option sets the working directory the same way. A run that replaces either while another run is active throws.
  - `withEnv(env, fn)` runs `fn` with the environment replaced and keeps its result's type, for typed `app.run()` tests: `await withEnv({}, () => app.run(["deploy"], input))`.
  - Core: the `env` option of `run()` and `execute()` is removed. Flags' `env` fallbacks read `process.env`; isolate a test with `withEnv()` or the helpers' `env` option.
  - `@crustjs/prompts/testing`: `createPromptIO()` gains `resize(columns, rows)`, and its output reports `rows` (24 at first).

### Patch Changes

- [#765](https://github.com/chenxin-yan/crust/pull/765) [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each `execute()` and `run()` call does less work, which shows most in a process that runs many commands, such as an MCP server or a test suite. What a command prints and returns is unchanged.
  
  - An invocation builds its Extension context only when a hook, a flag handler, or the renderer reads it, and no longer waits a turn for each Extension that has no hook in a phase. Hooks run in the same order; work an application queues on its own with `queueMicrotask()` or an unawaited promise can run later relative to them than it did.
  - The action's `stdout` and `stderr` take `write`, `isTTY`, and `columns` from a shared prototype instead of defining all three on every stream. They read the same and are still read-only; `Object.hasOwn(stdout, "write")` is now `false`.
  - A prepared command's flag definitions are listed once instead of on every parse, and a command with no argument or flag schema skips input validation. An `.output()` schema is validated as before.
  - On Linux, checking whether `SIGHUP`, `SIGINT`, `SIGQUIT`, or `SIGTERM` is inherited as ignored no longer loads `node:os`, which cost Bun at every start.

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

- [#766](https://github.com/chenxin-yan/crust/pull/766) [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Type-checking an app costs fewer type instantiations: 105,518 instead of 158,042 for 100 commands that each take one argument and three flags (TypeScript 7), and 12.4% fewer on this repository's own 100-command fixture, which uses Contexts and schemas throughout.
  
  A definition that no compile-time check can reject now skips those checks: a `.flags()` record with literal keys and no `parse`, `schema`, `requires`, or exclusive group, and no `choices` beside a `default`; a first `.args()` positional with no `schema` or `parse`, and no `choices` beside a `default`; and an `.add()` or inline `.command()` whose definitions use no Context. Any other definition is checked as before, so the same compile-time errors are reported.
  
  The values of plain arguments and flags are inferred from `type`, `required`, and `default` alone, and typed `run()` and `at()` find their path by walking the command tree instead of listing every path of the application.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A command snapshot's `subCommands` and `flags` records, and an exclusive group's member `flags`, have no prototype. Looking up an untrusted word, as `snapshot.subCommands[word]` for `mycli help constructor`, used to return an inherited `Object.prototype` member instead of `undefined`, which crashed code that then read `.meta` from it.

- [#731](https://github.com/chenxin-yan/crust/pull/731) [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ExtensionContext.sources` maps have no prototype, so `ctx.sources.flags[name] === undefined` holds for an unset flag or argument named like an `Object.prototype` member, such as `constructor` or `toString`.

- [#693](https://github.com/chenxin-yan/crust/pull/693) [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Export the `UseSource` and `UsedContexts` types: what a command's `.use()` accepts, and the Contexts such a call adds to `ctx`, for a library whose own `.use()` forwards to a command's.

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#764](https://github.com/chenxin-yan/crust/pull/764) [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--help` starts faster, and is styled and wrapped for the stream it is written to.
  
  - `help()` styles its output for the invocation's `stdout` instead of `process.stdout`: `--help`, the `help` command, and the help `didYouMean({ mode: "help" })` prints. Help captured through `execute({ io })` or `captureExecute()` is plain unless that stream reports a terminal or `FORCE_COLOR` or `--color` forces colors. `renderHelp()` names no stream and still follows `process.stdout`.
  - On a narrow terminal, a description with fewer than 16 columns left beside its label goes on the lines below the label. Descriptions used to wrap to at least 20 columns however little room was left. Text still breaks only at spaces, so a label or a word wider than the terminal overflows it.
  - Outside Windows, Core no longer loads `node:tty`, and `node:net` with it, to learn that a pipe or a file is not a terminal, nor on Linux for `/dev/null`: one `fstat` answers it. This runs whenever something reads `stdout.isTTY` or `stdout.columns`, as help does.
  - A built CLI no longer bundles the chainable `style` object for help, `@crustjs/style` builds its Unicode property patterns the first time it measures a string that is not printable ASCII, and a parent's help lists children that have only metadata in one pass.
  
  **Behavior change:** the styling a description, an example, or a section body carries now follows the rules of help's own styling, from `help()` and from `renderHelp()`. On a terminal with `NO_COLOR` or `--no-color`, their colors go and their bold, underline, and hyperlinks stay; a description's own colors used to stay, and a section body used to lose everything. Where no ANSI goes (a pipe or file, `TERM=dumb`, `FORCE_COLOR=0`), help prints none; a description's or an example's styling used to stay.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** an OpenAPI `integer` parameter or top-level body field, or a list of them, becomes an `integer` flag or argument instead of a `number` one, and help shows `<integer>`. `--limit 1.5` is now a usage error before any request, and so is an id a JavaScript number cannot hold exactly: `--id 9007199254740993` used to be rounded and sent as `…992`, another resource. A body field from `--request-body` must be such an integer too. The spec's `minimum` and `maximum` are still left to the API.
  
  Core's error for an integer outside ±9007199254740991 now says so, `Expected an integer from -9007199254740991 to 9007199254740991 for --id; larger ones lose precision.`, instead of `Expected an integer for --id.`

- [#767](https://github.com/chenxin-yan/crust/pull/767) [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI carries less code it does not use.
  
  - A program that defines no Context is bundled without the code that serves Contexts, about 2 KB gzip. Each Context carries that code with it, so a bundler drops it when nothing calls `defineContext()`. There is nothing to configure. A CLI that uses a Context is about 0.3 KB larger.
  - A Context or Extension defined by another copy of `@crustjs/core`, such as a second installed version, is refused where it is handed to an app, with a `DEFINITION` error of reason `foreign-handle`. Before, it failed inside Core with a `TypeError`.
  - A CLI that uses `man()` no longer carries the page renderer: `crust build` runs it, the built CLI never does. About 2.7 KB gzip.
  - Bundled with esbuild and the build marker defined, a CLI no longer carries the snapshot protocol, about 1.2 KB gzip. Output from `crust build` is unchanged.
  - Core no longer makes a Node runtime package carry Bun's helper for `await using`.
  - Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0

## 0.6.1

### Patch Changes

- [#658](https://github.com/chenxin-yan/crust/pull/658) [`ea0d1a7`](https://github.com/chenxin-yan/crust/commit/ea0d1a725e0cd2164fb22213d53d0875aef028f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Arguments can take only the tokens after `--`. Set `afterDoubleDash: true` on the last argument (like clap's `Arg::last`) to write a task runner such as `run <task> [packages...] -- <extra...>`: `run build core -- --watch` sets `packages` to `["core"]` and `extra` to `["--watch"]`. The other arguments fill only from tokens before `--`, tokens after it that the argument doesn't take reach `rawArgs`, and a missing required one reports `Missing required argument "<extra>" (pass it after "--")`. Help, man pages, skills, and `--llms` show it as `[-- <extra>...]`. Typed `run()`, `--input`, and MCP take it by name. `nextSteps()` prints it after `--`. Only the last argument can set it, and the argument before it may be variadic; anything else is a TypeScript error and a `DEFINITION` error (`after-double-dash-position`).
  
  Without the option, `--` works as in 0.6.0 and as POSIX specifies: later tokens are never flags, still fill empty arguments in order (`seek -- -5` binds `-5`), and the rest reach `rawArgs`.
  
  Shell completion now follows the same rules: after `--` it offers no flags or subcommands, keeps completing argument slots, and offers an `afterDoubleDash` argument's values only there. As before, zsh completes arguments only for commands without subcommands.

- [#654](https://github.com/chenxin-yan/crust/pull/654) [`86ed2ed`](https://github.com/chenxin-yan/crust/commit/86ed2edda03df62240c02e6851991d12a0789b9c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A run that Ctrl-C (`SIGINT`) or `SIGTERM` cancelled now ends by that signal. Once the action, `postRun` hooks, Context disposal, and failure rendering finish, `execute()` resolves to `130` / `143` as before, so code after it still runs; when the event loop then drains (`beforeExit`), Core re-raises the signal, so the process dies by it and shells report `130` / `143`. A Ctrl-C now stops a shell loop such as `for p in a b c; do cli build $p; done`, which only stops for a child killed by `SIGINT`. Calling `process.exit()` or changing `process.exitCode` after `execute()` keeps that exit instead. `process.exitCode` is also set to `130` / `143`, and is the exit status when another listener still owns the signal, on Windows, or when `execute({ io })` captures output in-process (tests and `@crustjs/testing` never re-raise). An aborted `execute({ signal })` still exits `130` without re-raising. A signal that arrives while synchronous work blocks the event loop is no longer dropped when that work returns: the run ends by it instead of exiting `0`.
  
  **Behavior change:** an action that ignores `ctx.signal` and completes (or fails) after the first `SIGINT`/`SIGTERM` no longer resolves `0` (or `1`); `execute()` resolves `130` / `143` and the process ends by the signal. A parent that reads the child's exit code now sees a signal (`signal: "SIGINT"`, `code: null` in Node's `child_process`) instead of exit code `130` / `143`.

- [#657](https://github.com/chenxin-yan/crust/pull/657) [`caacfa5`](https://github.com/chenxin-yan/crust/commit/caacfa535459131445a3101f1eefb837f17759dd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Inline commands take the same config as `defineCommand()`: `.command(name, { description, aliases, hidden, usage, sections }, recipe)`. Help, `--llms`, skills, and completions now list a description for inline commands, and their aliases route and are checked against sibling names like those of added definitions.
  
  An inline `.command()` child's action now types the Context-owned flags it parses: those of the Contexts its parent declares with `.use()` or `.provide()` before the call. Before, `flags.home` was a type error although `--home` was parsed.
  
  A group command no longer has to `.use()` the Contexts of the commands it adds. A definition demands its own `.use()` Contexts plus its children's demands that it doesn't provide itself, and TypeScript checks them where the group is added, as for any command. The group doesn't parse those Contexts' flags; they stay on the commands that use them. A demand that nothing provides now names the command and the fix: `Context "config" needed by "version" is not provided: .provide() it on an ancestor`.

- [#659](https://github.com/chenxin-yan/crust/pull/659) [`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - MCP tools and command input now match what a command actually receives.
  
  - Tool input schemas and `schema <cmd>` no longer list flags an Extension declares, such as `help`, `json`, `input`, `llms`, or `color`; Context-owned flags such as `confirm()`'s `yes` stay. `CommandSnapshot` and `FlagSnapshot` gain an `extension` field naming the Extension that contributed a command or flag. Sending such a key in a tool call or in `--input` JSON fails with `Flag "--json" is not command input: set it on the command line`, so `{"input": "-"}` can no longer read the MCP server's stdin and stall the session. An argument that shares an Extension flag's name, such as `<input>` next to `input()`, is now valid command input instead of an error.
  - MCP tool calls now apply flag `env` fallbacks: a flag the input omits reads its variable from the server's `process.env`, then its default, as on the command line, so an MCP client's `env` configuration reaches tool calls. Env-backed flags are optional in tool input schemas, with the variable named in their description.
  - `run()` now applies flag `env` fallbacks from `process.env`, like the command line, and gains an `env` option that replaces it: `app.run(path, input, { env: {} })` keeps results independent of the caller's shell, e.g. in tests. `execute()` gains the same `env` option. Env-backed flags are optional in typed `run()` input.
  - `mcpExtension()`, `createMcpServer()`, and `toolsFromSnapshot()` serve only the application's own commands. Extension commands such as `completion`, `schema`, `skills uninstall`, and `@crustjs/openapi`'s `api` become tools only when the new `include` option names them.
  - `readStdin()` from `@crustjs/utils/process` rejects with `stdin is in use by another reader` while another reader, such as the MCP stdio transport, consumes stdin.
  
  **Behavior change:** `run()` results now depend on `process.env` for flags with an `env` binding that the input omits, and an invalid value there fails the run; pass `{ env: {} }` to keep the 0.6.0 behavior. `--input` JSON that set `json` or `help` now fails; pass those flags on argv. MCP clients lose the Extension commands from their tool list unless `include` names them.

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
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529)]:
  - @crustjs/utils@0.3.1

## 0.6.0

### Minor Changes

- [#553](https://github.com/chenxin-yan/crust/pull/553) [`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Listing commands no longer builds them. In `ctx.rootCommand`, `ctx.command`, and `COMMAND_NOT_FOUND` details, a child that has not been built exposes its `defineCommand()` metadata (`name`, `description`, `aliases`, `hidden`, `usage`) without running its recipe. Reading its `meta.sections`, `hasAction`, `args`, `flags`, or `subCommands` builds it. `help()` lists subcommands from that metadata, and an unknown command no longer builds the parent's whole subtree. Root `--help` on a 200-command CLI now runs no command recipes.
  
  **Behavior change:** a command whose recipe throws no longer breaks root help or unknown-command reporting. `cli --help` still lists it, and `cli typo` reports `Unknown command "typo"`, with a `didYouMean()` suggestion, instead of the unrelated recipe error. The broken command still fails when it is run or when `app.snapshot()`, `crust build`, or its own help reads it. On a child that has not been built, `meta.sections` is an accessor, so the key is present even when its value is `undefined`. `app.snapshot()` is unchanged: it builds and validates the full tree.

- [#600](https://github.com/chenxin-yan/crust/pull/600) [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extensions can bind structured input from `setup` or `preRun` with `ctx.bindInput({ args, flags, raw })`, for example a JSON object read from a flag. Arguments, flags, and passthrough tokens given explicitly on argv win, even when equal to the default; every other supplied key replaces the environment value or default, converted exactly as typed `run()` input. Under `run()`, supplied keys replace the typed input. The last call wins, and `ctx.args`, `ctx.flags`, `ctx.rawArgs`, validation, and the Command Action use the bound values. Binding in `setup` lets every `preRun` check see them whatever the `.extend()` order; a bound flag never selects a flag handler.

- [#568](https://github.com/chenxin-yan/crust/pull/568) [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A command name or flag spelling typed as `string` no longer switches off compile-time collision checks among the statically known ones. Before, one runtime-only name in an `.add()` chain, an Extension, or a `.provide()` or `.extend()` call let every later literal collision through to the runtime `DEFINITION` error; now these are compile errors:
  
  - `.add()`/`.command()` after `.add(dynamicCommand)` reusing an earlier sibling's name or alias, including one added in the same batch as the dynamic command
  - an Extension command colliding with an app command or an earlier Extension's command after an Extension with a runtime-only command name, in the same `.extend()` call or a later one, and an Extension's literal command colliding beside its own runtime-only one
  - an Extension builder `.add()` reusing an earlier literal command after a runtime-only one
  - Extension flags or Context-owned flags colliding with earlier ones after an Extension or Context with runtime-only flag spellings in the same `.extend()` or `.provide()` call, and Extension flags colliding with an added command's flags after a command with a dynamic flag record
  
  The runtime-only names themselves are still checked when the app prepares. Flags are the remaining exception: once a command's own flags include a runtime-only spelling, its later flags are checked against the earlier ones only at runtime.

- [#608](https://github.com/chenxin-yan/crust/pull/608) [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension hooks can find where a command definition is mounted: `ctx.commandPathOf(definition)` returns the canonical names from the application root through the command added from that definition, like `ctx.commandPath`, or `undefined` when the application does not mount it. Definitions match by identity (a `.as()` copy is a different definition); one added more than once resolves to its shallowest path.

- [#618](https://github.com/chenxin-yan/crust/pull/618) [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Context's owned flags now appear only on commands whose `ctx` exposes the Context, where they have an effect:
  
  - the command that `.provide()`s it, and inline `.command()` children added after it, as before
  - a reusable command that declares it with `.use()`, together with the flags of the Contexts its setup uses, transitively
  - for an Extension-provided Context: the root, its inline children, and the commands that `.use()` it or the Extension (`.use(confirm)` gives `--yes` only to that command); every command when the Extension's hooks `.use()` it
  
  A command that `.use()`s a Context may also `.provide()` it; the two share its flags. A command that `.use()`s a Context parses the declared Contexts' flags, as declared: a different same-name Context that fulfills the `.use()` must own exactly the same flags with equal definitions, and the Contexts its setup uses must own only flags the command parses, or preparing the app fails with a `DEFINITION` error, reason `context-flags-not-parsed`. To replace only the value, provide the same factory, such as its `.of()` double.
  
  Parsing, help, completions, manual pages, snapshots, and typed `run()` agree: elsewhere the flag is unknown. `.use()` also adds the flags to the command's `flags` type. Pulling a flag-owning Context on a command that does not parse its flags (only possible through an untyped access) fails with a `DEFINITION` error, reason `context-flags-not-parsed`.
  
  **Breaking:** a reusable command (`defineCommand()` + `.add()`, or an Extension command) no longer accepts the flags of Contexts provided on its parent path unless it declares the Context with `.use()`, and an Extension-provided Context's flags no longer reach every command. A same-name provider with other flags than a Context a command `.use()`s, such as another default, is now a `DEFINITION` error. To migrate, add `.use(context)` (or `.use(extension)` for an Extension's Contexts) to each reusable command that should accept the flag, or `.use(context)` to the Extension when its hooks read the Context; give a replacing same-name Context the declared flags, or provide the declared factory.

- [#586](https://github.com/chenxin-yan/crust/pull/586) [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tokens after `--` now fill positional arguments. A positional value that starts with `-` can be passed after `--`, so `seek -- -5` binds `-5` to the first positional argument. Before, `seek -5` failed with `Unknown flag`, and `seek -- -5` left `-5` in `rawArgs`, so a required positional argument was reported missing. Tokens after `--` still never parse as flags.
  
  **Behavior change:** declared positional arguments that are still unfilled take tokens after `--` first, and only the remaining tokens reach the action as `rawArgs`. A command without positional arguments keeps receiving every token after `--` in `rawArgs`. A command with an optional or variadic positional argument now binds the first token after `--` (or all of them, for a variadic argument) to that argument. For example, `wrap [target] -- --watch src` now sets `target` to `--watch` and `rawArgs` to `["src"]`, where `target` used to be `undefined` and `rawArgs` held both tokens. To keep forwarding everything after `--`, pass every non-variadic positional value before `--`, or read them from `rawArgs` and drop the positional argument. A variadic positional argument now takes every token after `--` (`wrap src -- --watch` with `files...` sets `files` to `["src", "--watch"]`), so a command that forwards `rawArgs` should not declare one. `run()`'s `raw` input is unchanged and never fills `args`.
  
  The MCP tool schema's `raw` description no longer says its values act as if written after `--`; they are received as `rawArgs` and never fill arguments.

- [#567](https://github.com/chenxin-yan/crust/pull/567) [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `ParseErrorDetails` no longer has a `value` field. Core stopped populating it; read `flag` or `argument` instead.

- [#603](https://github.com/chenxin-yan/crust/pull/603) [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension behavior no longer depends on `.extend()` order. An invocation runs `setup → handle → preRun → validation → action → postRun`:
  
  - `.setup()` configures the process before anything prints and registers cleanup with `ctx.defer()`.
  - `.handle(flag, run, { eager })` lets an Extension take over the invocation when the user passes one of its flags. Eager handlers win first, then the flag given first on the command line, as in Click, argparse, and GNU tools.
  - `.noAction()` runs when the command has no Command Action and no handler took over; an application can have one.
  - `preRun` runs only when the Command Action will, so checks and notices there never fire on `--help` or `--version`. It can fail the invocation by throwing.
  
  **Breaking:** `ctx.handled()` and the `Handled` type are removed; use `.handle()`. Help and snapshots list Extension flags by name instead of registration order.

- [#556](https://github.com/chenxin-yan/crust/pull/556) [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `.extend()` now only records Extensions. The app applies the final Extension list when it prepares (first run, `app.snapshot()`, `at()`, or `crust build`), so Extensions behave the same whether commands were added before or after `.extend()`. Registering an `ExtensionId` again also rescues an earlier registration of that id that conflicted, on the root and on every command; before, the conflict could still fail the run.
  
  **Behavior changes:** the first one only shows up in programs TypeScript already rejects, such as dynamic or `as never` inputs. The flag order change is visible in the help of any app that adds commands or defines root flags before `.extend()`.
  
  - `.extend()` no longer throws. A collision between an Extension-provided flag and the app's flags, or a missing Context for an Extension's `.use()` or `.provide()`, is now a `DEFINITION` error when the app prepares: a `failed` outcome from `run()`, a rendered error from `execute()`, or a rejection from `app.snapshot()`.
  - Flags owned by Extension-provided Contexts are listed first on every command, before the command's own flags. Commands added before `.extend()` and root flags defined before it used to list them after, so their help output changes order.
  - A command added before `.extend()` that provides its own Context with the name of an Extension-provided one now also accepts the flags the Extension's Context owns, like a command added after `.extend()`. Its own Context still supplies the value.

- [#592](https://github.com/chenxin-yan/crust/pull/592) [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `execute()` now writes its default output synchronously to file descriptors 1 and 2 instead of through `process.stdout` and `process.stderr`, so CLIs start faster. Large output piped to another program is no longer cut off when an action calls `process.exit()` right after writing it, and a `console.log` after a large write no longer lands in the middle of it on Bun. Windows keeps writing through `process.stdout` and `process.stderr`.
  
  **Behavior change:** replacing `process.stdout.write` or `process.stderr.write` no longer captures Crust's output on macOS and Linux. Pass `execute({ io })` or use `captureExecute()` from `@crustjs/testing` instead. Print from actions with `stdout()` and `stderr()` rather than `console.log`: only output that goes through them is captured by `run()`, tests and MCP, and kept in order with Crust's own output.

- [#581](https://github.com/chenxin-yan/crust/pull/581) [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `.flags()` no longer checks at runtime that each flag definition is an object when TypeScript already rejects it, such as a string or an array in place of a definition. A `null` or `undefined` definition, a `null` or `undefined` record, and a record whose prototype is not `Object.prototype` or `null` (such as a `Record`-typed literal written with a `__proto__` key) still throw a `DEFINITION` error with `reason: "invalid-flags"`.

- [#609](https://github.com/chenxin-yan/crust/pull/609) [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Command Actions can stream events as `async function*` generators: each `yield` emits an event and the `return` value becomes the result, validated by `.output()` when declared. `run()` and `execute()` take an `onEvent(event)` option that receives each event live, an Extension's `Renderer` gets `stream()` once before the first event and `event(value)` per yield, and the `run()` outcome and `postRun`'s `InvocationOutcome` carry the yielded values as `events` (`[]` for a generator that yields nothing; absent for ordinary actions), typed from the yields in `run()`. Events are never printed by default. Cancellation, or a throwing renderer `event` or `onEvent` callback, closes the generator with `return()` and fails the invocation, keeping the events yielded so far.

- [#587](https://github.com/chenxin-yan/crust/pull/587) [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A generic command factory such as `function deployTo<const N extends "staging" | "production">(name: N) { return defineCommand(name, …) }` now compiles, also with literal `aliases`, and `run()` keeps its typed results. Before, `defineCommand()` and `.as()` rejected a generic name with `TS2345`.
  
  **Type change:** a literal command name that can't route, such as `"-x"`, `"my cmd"`, `""` or `"__proto__"`, is now a compile error where the definition is passed to `.add()` (on an app, in a recipe, or on an Extension, including when spread from an array), not at `defineCommand()` or `.as()`. So is an alias equal to its command's own name. The command-name error text is unchanged; the self-alias error now reads `Command "issue" must not list its own canonical name as an alias`. A definition that is never added no longer fails typecheck, but `defineCommand()` and `.as()` still throw a `DEFINITION` error at runtime. `.command()` names and the shape of `defineCommand()` config aliases (blank, whitespace, a leading `-`) are still checked at the call.

- [#563](https://github.com/chenxin-yan/crust/pull/563) [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Literal definition mistakes now fail typecheck, and computed values throw a runtime `DEFINITION` error.
  
  - Breaking: a flag name, alias, or `short` must not contain whitespace or start with `-`, and a name or alias must not contain `=`. Such spellings used to register without error: the parser adds the dashes and splits `--name=value` at the first `=`, so a name like `"a=b"` could never be matched, and `"--output"` as an alias meant typing `----output`. Literal spellings now fail typecheck (`FIX_SPELLING_SHAPE`), and dynamic ones throw a `DEFINITION` error (`reason: "invalid-spelling"`). To migrate, drop the dashes (`aliases: ["output"]`) or pick another name.
  - An empty literal `env.name`, `delimiter`, or `env.delimiter` fails typecheck (`FIX_EMPTY_ENV`, `FIX_EMPTY_DELIMITER`).
  - `defineExtensionId()` rejects an empty or untrimmed literal id (`FIX_EXTENSION_ID`).

- [#650](https://github.com/chenxin-yan/crust/pull/650) [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Core value errors never print the raw value, so a secret read from an `env` binding stays out of CI logs and agent transcripts. They name the argument or flag, plus the variable when the value came from the environment. Message wording changes: `Invalid value "x" for --mode. Expected one of: …` is now `Invalid value for --mode. Expected one of: …`, `Expected number for --port, got "x"` is now `Expected a number for --port.`, `Invalid URL for --base: "x"` is now `Invalid URL for --base.` (the missing-protocol hint stays), and `Invalid JSON for --data` drops the engine's parse reason (the shell-quoting tip stays). Typed `run()` and bound input use the same wording, as in `Expected a number for --port.` (was `Expected number for --port`), `Expected a URL for --home.`, and `Expected a JSON value for --data.`. An environment value adds its source, as in `Expected a number for --port (from $PORT).`; a `noNegate` env message reads `(from $NAME)` too. These errors no longer carry the native `URL` or `SyntaxError` as `cause`, since engines quote the input there. A flag rejected before a subcommand (`flag-not-forwardable`) is named without its inline value in the message and `details.flag` (`--token=x` reports `--token`). Error codes are unchanged. Messages from your own `parse` functions and Standard Schema issues are printed as written; unknown commands and extra positional arguments are still echoed so typos stay visible.

- [#602](https://github.com/chenxin-yan/crust/pull/602) [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands can declare their result with `.output(schema)` (any Standard Schema). Declared before `.action()`, TypeScript requires the action to return the schema's input type; at runtime Crust validates the awaited result and returns the schema's output as the `result`, typed in `run()` and passed to `postRun`. A rejected result fails with the new `OUTPUT` `CrustError` code (`details.issues`, paths relative to the result). `CommandSnapshot.outputSchema` carries the result's draft 2020-12 JSON Schema when the schema implements Standard JSON Schema, and `@crustjs/core/tooling` exports `standardJsonSchema(schema, "input" | "output")`, which returns that JSON Schema or `undefined` when the schema has no converter or it throws. Commands without `.output()` are unchanged. `@crustjs/utils/schema` exports the `StandardJSONSchema` and `InferInput` types.

- [#596](https://github.com/chenxin-yan/crust/pull/596) [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension `postRun` hooks now receive the Command Action's result. A `completed` `InvocationOutcome` carries the action's awaited return value as `result` (`undefined` for a command without an action), in both `run()` and `execute()`. `execute()` still resolves to an exit code, and `run()` is unchanged.

- [#545](https://github.com/chenxin-yan/crust/pull/545) [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up type-checking of `.add()` chains and command recipes: type-check cost now grows linearly with the number of commands. Compile-time error messages are unchanged. Three corner cases change:
  
  - Explicit type arguments on `.flags()`, `.args()`, `.add()`, and `.command()`, such as `app.add<readonly [typeof deploy]>(deploy)`, are now a compile error (`FIX_EXPLICIT_TYPE_ARGUMENTS`). Remove them; these methods infer their type arguments from the builder they are called on. This also removes the explicit-tuple way to call `.add()` on a builder union (`condition ? app.add(a) : app`); write the chain in each branch instead. `.action()`, `.provide()`, `.use()`, and `.extend()` are unchanged.
  - `.add()` and `.command()` on a builder union whose branches differ, such as `(useTelemetry ? app.extend(telemetry) : app).add(child)`, are now a compile error, like the other builder methods already were. Keep the command shape static or write the chain in each branch (see [Conditional chains](https://crustjs.com/docs/api/crust#conditional-chains)).
  - Reassigning a builder variable with commands whose names are not literal types, as in `for (const name of names) app = app.add(defineCommand(name, recipe))`, no longer compiles. Register the list in one call: `app.add(...names.map((name) => defineCommand(name, recipe)))`.

- [#560](https://github.com/chenxin-yan/crust/pull/560) [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `.flags()` on commands, Contexts, and Extensions accepts one record keyed by flag name: `.flags({ out: { type: "string", short: "o" }, "dry-run": { type: "boolean" } })`. A compile error lands on the offending flag's own object literal. `defineFlag(def)` defines a reusable flag without a name; the key it is attached under names it, so `.flags({ format })` and `.flags({ output: format })` share one definition.
  
  - A flag whose name is integer-like, such as `"2"` or `"10"`, now throws a `DEFINITION` error (`reason: "integer-like-name"`), because JavaScript lists such keys first and would reorder help and snapshots. A literal key is also a compile error, as is an unquoted number key such as `1.5` (write `"1.5"`). `.flags()` input that is not a plain-object record of object definitions throws a `DEFINITION` error (`reason: "invalid-flags"`), including a record written with a literal `__proto__` key, which sets the record's prototype instead of naming a flag.
  - The Extension flag type argument is now a record: the fourth type argument of `Extension` and `ExtensionFactory` is an `ExtensionFlagsDef` (default `{}`) instead of a tuple of named definitions, and `InferExtensionFlags` takes that record. Annotations such as `ExtensionFactory<[], {}, [], [], Commands>` become `ExtensionFactory<[], {}, [], {}, Commands>`. The third type argument of `ContextBuilder` is likewise the owned flag record.

- [#575](https://github.com/chenxin-yan/crust/pull/575) [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Compile-time collision checks between Extension flags and the flags of commands below the root now follow the runtime: only recursive Extension flags (the default) and flags owned by Contexts an Extension provides reach those commands.
  
  No longer compile errors, since the app runs:
  
  - a nested child added inside an inline `.command()` recipe after `.extend()` of an Extension with recursive flags (`Flag spelling "trace" collides with a registered Extension flag`)
  - a child, inline `.command()`, or Extension command declaring a spelling of an Extension flag with `recursive: false`, which is registered only on the root
  
  Now compile errors, where the runtime already throws `DEFINITION`: after an Extension with runtime-only recursive flags, an inline `.command()` or Extension command declaring a flag that collides with an inherited Context flag or a statically known recursive Extension flag.

- [#562](https://github.com/chenxin-yan/crust/pull/562) [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `.flags()` on commands, Contexts, and Extensions takes only the record form, and `defineFlag()` takes only a definition. The named form `.flags({ name: "out", type: "string" }, …)` and `defineFlag(name, def)` are removed, along with the `NamedFlagDef` and `NamedExtensionFlagDef` types. Each call takes exactly one record; call `.flags()` again to add more. A flag's key is its name:
  
  ```ts
  const format = defineFlag({ type: "string", choices: ["json", "yaml"] });
  app.flags({ out: { type: "string", short: "o" }, format });
  ```

- [#648](https://github.com/chenxin-yan/crust/pull/648) [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `Renderer` can render cleanup failures with a new optional `cleanup(error)` member. In `execute()`, Core calls it once for each cleanup failure it used to print as plain `Cleanup failed: …` lines (several cleanups that fail together are passed one by one): a Context disposal or deferred cleanup that fails after a failure was already rendered, and cleanup that fails while a cancellation unwinds. Without `cleanup`, or if it throws, Core prints its plain lines as before, so a cleanup failure is never hidden. Exit codes and `run()` are unchanged.

- [#597](https://github.com/chenxin-yan/crust/pull/597) [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An Extension can choose how an invocation's output is rendered with `.renderer(select)`. After every setup, Core calls and awaits `select(ctx)` once (it may be `async`, to load a formatter lazily); the returned `Renderer` receives the Command Action's and Contexts' `stdout()` lines (`text`) and `stderr()` lines (`diag`), the completed action's result (`result`), and, in `execute()`, a failure no `onError` hook claimed (`error`, in place of Core's `Error: …` lines). Return `undefined` to keep the default. Output written before the renderer is chosen waits for it; an application without `.renderer()` writes immediately, as before. A setup failure is rendered through the chosen renderer too (Core still calls `select`, falling back to the default if it fails; a failing `select` or renderer never replaces the setup failure); routing and argv syntax failures, before flags are bound, render by default. An Extension's own `ctx.stdout`/`ctx.stderr` bypass the renderer, exit codes are unchanged, and at most one Extension in an application may set `.renderer()` (a second is a `DEFINITION` error, `duplicate-renderer`).

- [#646](https://github.com/chenxin-yan/crust/pull/646) [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `execute()` now cancels on `SIGTERM` as well as `SIGINT`. Supervisors such as `docker stop`, Kubernetes, systemd, `timeout`, CI cancellation, and agent harnesses send `SIGTERM`, which used to kill the process on the spot and skip `postRun` hooks, Context disposal, and Effect finalizers. The first `SIGTERM` now aborts `ctx.signal` with an `AbortError` (`Terminated by SIGTERM.`), cleanup runs, and the process exits `143`; Ctrl-C still exits `130`, and so does an aborted `execute({ signal })`. Like Ctrl-C, a second `SIGTERM` within 50 ms counts as the same signal, a later one terminates unless another listener owns it, and a `SIGTERM` the process inherited as ignored stays ignored.
  
  **Behavior change:** a command that ignores `ctx.signal` now keeps running after the first `SIGTERM` until it finishes or a second `SIGTERM` arrives.

- [#611](https://github.com/chenxin-yan/crust/pull/611) [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Schema-backed args and flags now carry their Standard Schema's draft 2020-12 input JSON Schema in the Command Snapshot as `inputSchema` (when the schema can produce one), and `commandInputSchema()` from `@crustjs/core/tooling` advertises it for that definition when `run()` accepts what it describes: top-level `type` `"string"` (`"boolean"` for `type: "boolean"` flags), or `"array"` of those for variadic and `multiple`, without `$ref`/`$defs`. Other schema-backed definitions, such as `z.coerce.number()`, keep their token type. Output for non-schema definitions is unchanged. `CommandInputPropertySchema` widens `format` to `string` and `enum` to strings and booleans to match the keywords such schemas carry.

- [#628](https://github.com/chenxin-yan/crust/pull/628) [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CommandSnapshot.output` is `true` when the command declared `.output()`, even when its schema can't produce the JSON Schema `outputSchema` carries. Tooling uses it to tell commands that return data from the rest: `json()` prints only the JSON result of such a command under `--json`, dropping the text it prints with `stdout()`.

- [#595](https://github.com/chenxin-yan/crust/pull/595) [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/core/tooling` exports the command <-> JSON input mapping that `@crustjs/mcp` used internally. `commandInputSchema(command, path)` describes a command's input as one flat JSON Schema object (each arg and flag by name, plus `raw` for passthrough values), and `parseCommandInput(command, values)` turns such an object into structured `run()` input, converting `url` strings to `URL`s (an invalid one fails with the same `PARSE` error as argv, `Invalid URL for --name.`). Also exported: `commandInputFields(command)` (the arg and `url` field names that split uses), `RAW_INPUT_PROPERTY`, and the `CommandInputFields`, `CommandInputSchema`, `CommandInputPropertySchema`, `RunInputPayload`, and `RunInputValue` types. `@crustjs/utils/json` exports `parseJsonValue(value)`, which returns a detached copy of plain JSON data (reading each property once) and throws a `TypeError` for anything JSON would not round-trip, such as `undefined`, `NaN`, class instances, array holes, or cycles (`-0` is the one exception: it is kept, though `JSON.stringify` writes it as `0`); core uses it for this input and `@crustjs/mcp` for tool results.

- [#606](https://github.com/chenxin-yan/crust/pull/606) [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A command's `.use()` now also takes an Extension or Extension factory, standing for the Contexts that Extension provides: `.use(time)` gives the action `ctx.clock` when `time()` provides `clock`, without importing the Context factory. TypeScript checks those Contexts where the command is added, as for `.use(clock)`; at runtime, preparing an app that does not extend the Extension throws a `DEFINITION` error with the new reason `missing-extension`.

- [#601](https://github.com/chenxin-yan/crust/pull/601) [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `ExtensionContext.sources`, reporting where each argument's and flag's current value came from as a `ValueSource` (`"argv"`, `"run"`, `"env"`, `"bound"`, or `"default"`), keyed by argument name and canonical flag name; names without a value are absent. `sources.raw` is `"argv"`, `"run"`, or `"bound"` when passthrough tokens came from argv, typed `run()`, or `bindInput`. It reads live, so after `bindInput` the keys it supplied report `"bound"`. Extensions that convert structured input before `bindInput` use it to skip keys argv gave. `ValueSource` is exported from `@crustjs/core`.

- [#510](https://github.com/chenxin-yan/crust/pull/510) [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let `--help` and `--version` win over invalid flag and argument values. A value that fails type conversion, `choices`, or `parse`, from argv or an `env` binding, is now reported after Extension `preRun` hooks, ahead of missing required values, so `PORT=abc cli --help` and `cli --port abc --version` succeed in any argv order. Messages and error codes are unchanged, and the Command Action still never runs with an invalid value. Until the error surfaces, `preRun` and `postRun` hooks see the invalid flag or argument as `undefined`, not its default; Extension-owned defaulted value flags (and `noNegate` booleans with `env`) are now typed `T | undefined` in hook contexts to match. Action types are unchanged. Malformed argv (unknown flags, a missing option value such as `--port --help`) still fails before any hook runs.
  
  Reject blank and whitespace-only numbers: `--port ""` and `PORT=` now fail with `Expected a number for --port.` instead of becoming `0`. This also applies to `parseFlagValues` and `@crustjs/env` variables.

- [#559](https://github.com/chenxin-yan/crust/pull/559) [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An Extension command whose name or alias collides with an app command or another Extension's command is now a `DEFINITION` error (`reason: "command-collision"`) when the app prepares, matching `.add()` and the existing compile-time check. Before, one command silently replaced or shadowed the other. Breaking only for collisions TypeScript can't see, such as a name passed to `skills({ command })` as a `string`. Registering the same `ExtensionId` again still replaces its earlier commands.

- [#533](https://github.com/chenxin-yan/crust/pull/533) [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands now build on first use. `.add()` records each definition by name and metadata, and an invocation runs only the recipes on the path it routes through, so startup no longer grows with the number of commands and long `.add()` chains are linear. `ctx.rootCommand` and `ctx.command` are projected on demand.
  
  **Behavior change:** an error thrown by a command's recipe, or a recipe-time collision with an inherited flag or a missing Context demand, now surfaces when that command is run or the tree is inspected (`app.snapshot()`, help, `crust build`) instead of at `.add()`. Other commands keep working. Call `await app.snapshot()` in a test to validate every command eagerly.

- [#559](https://github.com/chenxin-yan/crust/pull/559) [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop runtime checks that only inputs bypassing the types could reach. Runtime checks now cover only values TypeScript can't see, such as names typed `string`, spread arrays, and `Record` definitions. Breaking only for callers that bypass the types (`as never`, `any`, or plain JavaScript):
  
  - `defineCommand()` without a recipe no longer throws a `DEFINITION` error (`missing-recipe`); the command fails with a `TypeError` when it is first built.
  - `version()` and `updateNotifier()` no longer throw when neither the call nor the root metadata supplies a version.
  
  `"missing-recipe"` is removed from `DefinitionErrorReason`.
  
  Runtime checks still reject a documentation section with both `only` and `except`, a flag `env` that is not `{ name: string, delimiter?: string }` (`invalid-env`), and a `delimiter` or `env.delimiter` on a flag without `multiple: true` (`delimiter-without-multiple`). Structural views can hide these properties from TypeScript without removing them at runtime.

### Patch Changes

- [#506](https://github.com/chenxin-yan/crust/pull/506) [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` when one `app.add(...)` or Extension `.add(...)` call registers 44 or more command definitions. The error names the `FIX_*` key and its text instead of the argument position. `.add<ExplicitTuple>(...)` on a builder union (`condition ? app.add(a) : app`) no longer reports a duplicate command name at compile time; `.add()` still throws for it at runtime.

- [#593](https://github.com/chenxin-yan/crust/pull/593) [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Argv is now tokenized by Crust itself instead of `node:util`'s `parseArgs`, so Bun and Node report malformed argv with the same messages (an unknown short in `-zx` is `Unknown flag "-z"` on both). A `short` of one code point, such as `"😀"`, is now accepted and works alone and in clusters. A `-` inside a short cluster (`-v-x`) is reported as an unknown flag instead of ending flag parsing like `--`. When argv contains several errors, the first one in argv order is reported.

- [#544](https://github.com/chenxin-yan/crust/pull/544) [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up type-checking of one `.add(a, b, …)` call with many command definitions: the extra cost of first using the returned app now grows linearly with the number of definitions instead of quadratically. Compile-time error messages are unchanged.

- [#543](https://github.com/chenxin-yan/crust/pull/543) [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up type-checking of command definitions and `.add()` chains. Compile-time error messages are unchanged.

- [#622](https://github.com/chenxin-yan/crust/pull/622) [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `execute()` keeps exit code `130` when cleanup fails after cancellation (Ctrl-C or an aborted `execute({ signal })`), so shell loops and scripts still see the interrupt. A `SuppressedError` whose `suppressed` side is an `AbortError` now counts as cancellation. Core still renders the cleanup failure (`Cleanup failed: …` for Context disposal, or the disposal error from an action's own `await using`) and stays silent about the abort itself. Previously these runs exited `1`.

- [#508](https://github.com/chenxin-yan/crust/pull/508) [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2344` in `@crustjs/core`'s shipped declarations for projects that enable `exactOptionalPropertyTypes` without `skipLibCheck`. `execute({ argv })` now accepts a `readonly string[]`, such as an `as const` fixture. `parseFlagValues()` from `@crustjs/core/tooling` now keeps inline `choices` as literal unions instead of widening them to `string`. `AnyContextInstance` is now exported, so the open provider form `ExtensionFactory<[], {}, readonly AnyContextInstance[]>` can be written. Code that mutated `ExecuteOptions.argv` through the interface must now copy it first.

- [#509](https://github.com/chenxin-yan/crust/pull/509) [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `error instanceof CrustError` now types `code` as the union of error codes and `details` as the matching details union instead of `any`; checking `error.code` narrows `details` like `.is(code)` does. Code that read code-specific `details` fields right after `instanceof` must narrow first. `details.reason` now autocompletes Core's reasons (exported as `DefinitionErrorReason` and `ParseErrorReason`) and still accepts any string. A `.flags()` brand error now lands on the offending flag's own definition (`Type '{ type: "string"; … }' is not assignable to type '… & { readonly FIX_DEFAULT_CHOICE: … }'`), and one `.flags()` call with two different spelling collisions is now rejected instead of compiling. `.extend()` of an Extension that needs root metadata the constructor lacks, such as `version()` without `new Crust(name, { version })`, now reports `FIX_ROOT_META: Extension requires root metadata "version"; …` instead of an internal `[defining].sections` variance error.

- [#572](https://github.com/chenxin-yan/crust/pull/572) [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` when about 50 or more chained `.extend()` calls register Extensions that add flags, including Extensions whose commands have subcommands.

- [#557](https://github.com/chenxin-yan/crust/pull/557) [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` when one `.extend(...)` call registers 45 or more Extensions. Error messages are unchanged.

- [#564](https://github.com/chenxin-yan/crust/pull/564) [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension commands are typed like commands added with `.add()`, as the docs describe:
  
  - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` when an app registers 45 or more Extension commands, whether one Extension `.add()`s them, one `.extend()` call passes many Extensions, or up to about 200 `.extend()` calls are chained.
  - Fix the same `TS2589` for one `.add()` call with about 50 or more literal commands followed by one whose name is only known at runtime.
  - A conditionally chosen Extension (`.extend(cond ? a : b)`) or an Extension with a conditional commands array no longer rejects every `run()` path. Like any Extension whose command names are only known at runtime, it leaves paths to runtime checks and makes `run()` results `unknown`, because it may re-register an earlier Extension's id.

- [#570](https://github.com/chenxin-yan/crust/pull/570) [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An `.extend()` call with an Extension whose command names are only known at runtime no longer makes every typed `run()` result `unknown`. Commands added with `.add()` or `.command()` keep their result types, since no Extension can replace them; only commands contributed by Extensions registered up to and in that call become `unknown`, because a same-id re-registration may replace them.

- [#585](https://github.com/chenxin-yan/crust/pull/585) [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` after about 90 chained `.flags()` calls on a command, or about 100 chained `.provide()` calls with Contexts that own flags. `defineExtension(…).flags()` and `defineContext(…).flags()` chains no longer hit the same limit.

- [#576](https://github.com/chenxin-yan/crust/pull/576) [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Typed `run(path)` and `at(path)` now type paths below a command the types can't see into, such as an Extension command after `.extend()` of an Extension with a runtime-only command name, as `RunOutcome<unknown>` instead of `RunOutcome<never>`. Such paths were already accepted and run at runtime; known paths stay precise and unknown paths under a fully typed tree are still compile errors.

- [#582](https://github.com/chenxin-yan/crust/pull/582) [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Flag value errors now use Crust's own wording instead of Node's `util.parseArgs` messages, and read the same on Node and Bun. A value-taking flag with no value reports `Missing value for flag "--count"`, adding `; to pass a value starting with "-", write --count=<value>` when the next token looks like a flag. A boolean flag given a value, such as `--force=yes` or `--no-force=yes`, reports `Flag "--force" does not take a value`. These `PARSE` errors carry `details.flag` (the canonical flag name) and `details.reason` (`"missing-value"` or `"unexpected-value"`).

- [#546](https://github.com/chenxin-yan/crust/pull/546) [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `TS2589: Type instantiation is excessively deep and possibly infinite` when one `.provide(...)`, `.extend(...)` or command `.use(...)` call brings in 46 or more Contexts. `.provide()` covers both apps and Extensions; `.extend()` covers an Extension that provides that many Contexts. Error messages are unchanged.

- [#547](https://github.com/chenxin-yan/crust/pull/547) [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands whose action always throws no longer fail type-checking when the app or recipe provides Contexts. This affected projects that type-check against the source, such as monorepo setups.
  
  The published types now reject assigning a builder with unmet Extension or Context demands where a satisfied builder is expected, matching type-checking against source. Previously the installed package accepted such assignments because the proof type was missing from its declarations.

- [#505](https://github.com/chenxin-yan/crust/pull/505) [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up type-checking of typed `app.run(path, input)` calls and fix `TS2590: Expression produces a union type that is too complex to represent` from `app.at()`/`app.run()` on apps with several hundred command spellings. One literal `run()` call on a 100-command app now costs about 0.3M type instantiations instead of 5.6M. If you pass explicit type arguments to `app.run(path, input)`, the second type parameter is now the selected command shape; the input type moved to third. Calls that pass only the path type argument (`app.run<readonly ["build"]>(...)`) are unchanged.

- [#511](https://github.com/chenxin-yan/crust/pull/511) [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Report a defaulted argument or flag as optional: a snapshot's `required` is now absent when the definition has a `default`, matching the parser, so help shows `app [target]` instead of `app <target>` and man pages, skills, and completion agree. `defineCommand()`, `.command()`, and `.as()` now reject command names that contain whitespace or start with `-`, the same rule aliases already follow: the router matches each name against one argv token and reads a leading `-` as a flag. Literal names fail typecheck (`FIX_NAME_SHAPE`); dynamic names throw a `DEFINITION` error (`reason: "invalid-name"`). The root name given to `new Crust()` is unaffected. `onError` hooks now see the routed command and `commandPath` when a subcommand's argv fails to parse (e.g. an unknown flag), instead of the root.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop Deno support. Crust now targets Bun and Node.js only.
  
  - `@crustjs/crust`: `crust.runtime: "deno"` and Deno targets are removed; `deno.json`/`deno.jsonc` no longer selects a runtime. `--minify` now defaults to `true` in `--help`.
  - `create-crust`: `--runtime deno` is no longer accepted.
  - `@crustjs/utils`: `PACKAGED_BUILD_KEY` and `isPackagedBuild` are removed from `@crustjs/utils/artifacts`, and Deno compiled executables are no longer detected.
  - `@crustjs/core`: the snapshot protocol no longer checks the packaged-build marker.
  - `@crustjs/mcp`: Deno standalone builds are no longer detected as compiled executables.

- [#540](https://github.com/chenxin-yan/crust/pull/540) [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Bun on Linux, a CLI started with a signal ignored (SIGHUP under `nohup`, SIGINT for a background job in a script) now keeps ignoring it. Core's Ctrl-C handling, timed `runProcess()` calls, and `crust build`'s snapshot step no longer listen for an ignored signal; listening replaced the ignore, and Bun restores the default action when the listener is removed, so the process could die from a signal it was started to ignore. Node already resets inherited ignores at startup, so nothing changes there. macOS on Bun still loses the ignore until Bun keeps the previous disposition (oven-sh/bun#47574). Adds `isSignalIgnored()` from `@crustjs/utils/signals`.

- [#552](https://github.com/chenxin-yan/crust/pull/552) [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An Extension with a `sections` callback, such as `skill()`, no longer makes every invocation build the whole command tree. The callback still runs when the application prepares, but its snapshot builds only the commands it reads, so `skill()` CLIs route lazily like any other app (about 15 ms faster per run on a 200-command CLI). As in apps without such a callback, a broken recipe in one command no longer fails unrelated runs; it surfaces when that command is used or when `app.snapshot()`, help, or `crust build` reads it.

- [#558](https://github.com/chenxin-yan/crust/pull/558) [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Start faster on Node. Core, Extensions, and utils load Node built-ins with `process.getBuiltinModule()` where they are used instead of static `node:*` imports, which made Node evaluate every lazy export of `node:fs` and `node:util` at startup. `node:stream`, which is expensive to load on Bun, now loads only for `run()` and for `execute()` with injected `io`.

- [#536](https://github.com/chenxin-yan/crust/pull/536) [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ctx.rootCommand` and `ctx.command` now project each child when it is first read. Reading root metadata, such as `updateNotifier()` resolving `rootCommand.meta.version`, no longer builds every command, while walking `subCommands` still sees all of them. Snapshots are reused across invocations when the entire command tree is already built and has no mutable defaults at the invocation's first snapshot read. Otherwise snapshots stay invocation-local, preserving their identity even if another invocation makes the tree reusable.

- [#541](https://github.com/chenxin-yan/crust/pull/541) [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `SIGINT` that arrives within 50 ms of the first is now treated as the same Ctrl-C. `npm run`, `npx`, `bun run`, and pnpm 10 relay the terminal's `SIGINT` to their child as well (npm/cli#8164), so a single Ctrl-C could arrive twice and force-quit the CLI before its cleanup ran. A second deliberate Ctrl-C still force-quits.

- [#512](https://github.com/chenxin-yan/crust/pull/512) [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up dispatch, help, and command registration. `run()` and `execute()` reuse one root Command Snapshot per prepared app instead of rebuilding it each time, so `command`/`rootCommand` keep the same identity across invocations; apps with `URL` or mutable JSON-array defaults still get a fresh snapshot each time, so later changes to a default stay visible. Snapshot objects keep fast property access, and `.add(...definitions)` checks name collisions in linear time; snapshot contents and collision errors are unchanged.

- [#522](https://github.com/chenxin-yan/crust/pull/522) [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Standard Schema without the optional `types` member now infers its output from the successful `validate()` result (awaited) instead of `unknown` in store fields, env variables, and schema-backed flags and arguments; declared `types.output` still wins. `defineEnv()` now rejects a literal default outside literal `choices` and an async `parse` at compile time, as `defineFlag()` does. A store schema whose output is not JSON data now fails with a `FIX_JSON_OUTPUT` message instead of "not assignable to type 'never'". `@crustjs/effect` exports the `HandlerInput` type that `service()` requires, and `@crustjs/core/tooling` exports `LocalValueBrand`.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0

## 0.5.6

No changes in this release.

## 0.5.5

No changes in this release.

## 0.5.4

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Invalid command aliases now throw a `DEFINITION` error with `details` (`reason: "invalid-alias"`), like every other definition error.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `defineCommand(name, config)` called from JavaScript without a recipe now throws a `DEFINITION` error (`reason: "missing-recipe"`) instead of a later `TypeError` from `.add()`.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - URL, path, and JSON parse errors now name the flag or argument that failed (e.g. `Invalid URL for --base: "x"`, `Path for <dir> cannot be empty`) and keep the original error as `cause`. A `~` path is now expanded correctly when the home directory contains `$`.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Dynamic flag and argument definitions with a default outside `choices`, or a multi-character `short`, now throw `DEFINITION` errors that name the definition and carry `details` (`reason: "default-outside-choices"` or `"invalid-short"`).

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Unknown-flag `PARSE` errors from argv now carry `details: { flag, reason: "unknown-flag" }`, matching structured `run()` input.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `isInstalledCommandName()` and `INSTALLED_COMMAND_NAME_RULE` to `@crustjs/core/tooling`: the one rule for installed command names (letters, digits, `.`, `_`, and `-`, starting with a letter or digit) shared by `crust build`, `create-crust`, and `completion()`.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `DocumentationFlag.spellings` now lists the single-dash form of one-character names and aliases, which the parser already accepts. `{ name: "port", short: "p", aliases: ["P", "listen"] }` documents `-p, -P, --port, --P, --listen`, so help, man pages, and skills show `-P` too.

## 0.5.3

### Patch Changes

- Updated dependencies [[`eca2876`](https://github.com/chenxin-yan/crust/commit/eca287680727e32da4b2770782342969398f7f09)]:
  - @crustjs/utils@0.2.2

## 0.5.2

### Patch Changes

- [#476](https://github.com/chenxin-yan/crust/pull/476) [`4a0fce5`](https://github.com/chenxin-yan/crust/commit/4a0fce520c5c6e528d2137c533d75fd779cd2b58) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename `ctx.finish()` to `ctx.handled()` in Extension `preRun` hooks. The returned token type `Finished` is now `Handled`, and the matching `RunOutcome` and `postRun` status `"finished"` is now `"handled"`. Update hooks to `return ctx.handled()` and outcome checks to `outcome.status === "handled"`.

## 0.5.1

### Patch Changes

- [#473](https://github.com/chenxin-yan/crust/pull/473) [`7ec6ded`](https://github.com/chenxin-yan/crust/commit/7ec6ded6f433081034ad49dc67017cb65608fffc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject unknown argument, flag, and top-level keys in `app.run()` and `handle.run()` inputs held in variables, not only in object literals. Keys set to `undefined` are still accepted. `RunInput` also omits the `args` or `flags` section when a command defines none, so editors stop suggesting it; a command without flags no longer accepts arbitrary `flags`.

- [#470](https://github.com/chenxin-yan/crust/pull/470) [`ea04984`](https://github.com/chenxin-yan/crust/commit/ea0498441ba9599c7c1dbf1cf1f3128f71f126d2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Restore editor autocompletion of command names in `app.run(path)` and `app.at(path)`. Invalid paths are still rejected at compile time.

- [#472](https://github.com/chenxin-yan/crust/pull/472) [`a7e083a`](https://github.com/chenxin-yan/crust/commit/a7e083a6794335ea0723c085ff405fa6f96a5fd1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Allow `.command()` inside `defineCommand` recipes, so subcommands can nest inline. The inline recipe sees the Contexts its parent declared with `.use()` or `.provide()` before the call.

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/utils@0.2.1

## 0.5.0

### Minor Changes

- [#455](https://github.com/chenxin-yan/crust/pull/455) [`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: replace config-based Context definitions with immutable fluent authoring: defineContext(name).use(...factories).flags(...defs).setup((input, options) => value). The terminal .setup() returns the same callable ContextFactory with .of(value). Factory options move out of the setup input into setup's optional second parameter, so annotating only `options: T` keeps ctx, flags, and the value inferred; optional or defaulted options can be omitted when calling the factory. Remove the defineContext(name, setup) and defineContext(name, config, setup) forms and ContextConfig; ContextSetup drops its Options type parameter (now ContextSetup<Flags, Deps>), and ContextBuilder is exported.

- [#450](https://github.com/chenxin-yan/crust/pull/450) [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: replace object-based extension definitions with immutable fluent authoring: defineExtension<MetaKeys>(id).use(...).provide(...).flags(...).add(...), followed by lifecycle methods. Configure extensions with .factory((extension, ...args) => extension...), preserving .id. Rename Context dependency configuration from uses to use. Remove the old object, factory-callback and curried defineExtension forms, ExtensionConfig, DefineExtensionWith, and exposed extension data fields; use ExtensionBuilder for authoring and Extension for registration.

- [#454](https://github.com/chenxin-yan/crust/pull/454) [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add typed environment Contexts with redacted validation errors and command-scoped help/man sections. Reuse the core flag value pipeline and preserve ENV errors in the Effect adapter.

- [#457](https://github.com/chenxin-yan/crust/pull/457) [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add experimental Deno runtime packages. With `"crust": { "runtime": "deno", "artifact": "package" }` (or `--artifact package`), `crust build` bundles each command with native `deno bundle`, which Deno marks experimental, into a root-only npm package whose `bin/<command>.js` files run on the consumer's installed Deno through `deno run npm:<package>/<command>` or `deno install -g`. The package embeds no runtime, carries no shebang or permission flags, and leaves every grant to the consumer. Building needs `deno` 2.5.0 or newer on PATH, checked in the project directory before `.crust/` is replaced; the bundler version is printed as `Compiler:` but not recorded as `embeddedRuntimeVersion`, and `engines.deno` stays a consumer requirement. `--minify`, `--env-file`, `crust.bunPlugins`, `--target`, and `crust.targets` are rejected for this mode. Deno binaries and their permissions are unchanged.
  
  Finished Deno packages mark themselves through a marker prepended to the bundle, preserving `import.meta.main` for the declared command, so `@crustjs/core` skips Command Snapshot and build-hook execution and `resolveArtifactDir()` from `@crustjs/utils/artifacts` resolves assets beside the installed package, without reading any environment variable. The package must be built against this `@crustjs/core` release or newer: with an older core, the finished package needs `--allow-env` and obeys build-only snapshot variables.

### Patch Changes

- [#452](https://github.com/chenxin-yan/crust/pull/452) [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Omitted variadic arguments now resolve their declared `default` as a one-element array (`[default]`) for both `execute()` and `run()`; supplied values still replace it.
- Updated dependencies [[`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/utils@0.2.0

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [#438](https://github.com/chenxin-yan/crust/pull/438) [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Replace string environment fallbacks with explicit `env: { name, delimiter? }` bindings. Keep flag-level `delimiter` argv-only, with independently configured environment splitting and immutable binding snapshots.

- [#438](https://github.com/chenxin-yan/crust/pull/438) [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `env: { name, delimiter? }` and `delimiter` to `FlagDef`. A flag with `env` reads the named environment variable when absent from argv (argv > env > `default`); the value goes through the same coercion, `choices`, `parse`, and schema path as an argv token and satisfies `required`. Flag-level `delimiter` splits string argv occurrences; `env.delimiter` independently splits environment text. Both require repeatable flags and drop empty segments, with no implicit separator inheritance. `FlagSnapshot`/`DocumentationFlag` carry the immutable environment binding and argv delimiter; help and generated man pages render `[env: NAME]` after the description and never the value. `formatDescription` accepts an optional trailing `env` argument. Structured `run()` input does not read the environment and is never split.

## 0.3.6

No changes in this release.

## 0.3.5

No changes in this release.

## 0.3.4

### Patch Changes

- [#425](https://github.com/chenxin-yan/crust/pull/425) [`26baf42`](https://github.com/chenxin-yan/crust/commit/26baf426534a2df0493a3be29c34f1574810fea1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Context cleanup no longer constructs new Contexts. Once every setup started during the invocation has settled, pulling a Context that was never built (from a `defer` callback or a fire-and-forget chain left by `postRun`) rejects with a `DEFINITION` `CrustError` whose `details.reason` is `context-during-disposal`, instead of opening a resource on the already-disposing stack and surfacing a raw `ReferenceError` while the value leaks. Promises for Contexts already built keep resolving during cleanup; whether the value is still live depends on `defer` registration order. The Node 22 disposal-stack fallback is now idempotent: disposing it twice runs each cleanup once, matching the native `AsyncDisposableStack`.
  
  `.execute()` no longer drops a cleanup failure that follows a rendered action or `preRun` failure: the disposal side of the escaping `SuppressedError` is written to `stderr` as `Cleanup failed: message` lines without calling `onError` again, and a cancelled action whose cleanup fails exits `1` as before. Core's default renderer lists the members of a `SuppressedError` chain or a genuine `AggregateError` (including the Node 22 fallback's aggregate) instead of printing a bare `Error: ` for their blank or boilerplate messages, bounded to 256 values with a final `[additional failures omitted]` line, and it terminates on self-referential or throwing-getter values. `run()` outcomes are unchanged.

- [#423](https://github.com/chenxin-yan/crust/pull/423) [`9d19b33`](https://github.com/chenxin-yan/crust/commit/9d19b33a077247f47689b64e1babe1527638b9ed) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Default invocation IO writes through `process.stdout`/`process.stderr` instead of `console.log`/`console.error`. Under Bun, once anything materializes `process.stdout` (a platform layer, a color library probing `isTTY`), the native console writer silently drops piped output past 64 KiB at exit ([oven-sh/bun#36419](https://github.com/oven-sh/bun/issues/36419)); the stream writer flushes it. Rendered text is unchanged.

- [#424](https://github.com/chenxin-yan/crust/pull/424) [`52e0938`](https://github.com/chenxin-yan/crust/commit/52e0938ceee270340c366afb59f756d455d1623a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add an invocation-scoped cancellation signal. Every Context setup, Command Action, Extension hook context, and `onError` fallback context now carries `signal: AbortSignal`. `execute()` accepts a caller-owned `signal` and handles Ctrl-C automatically: the first Ctrl-C aborts `ctx.signal` with an `AbortError`, allowing cooperative work to stop and cleanup to run; a second terminates unless another listener owns the signal. This changes the previous immediate-termination behavior: work that ignores the signal requires a second Ctrl-C to force-quit. The listener stays registered until the invocation settles so one-shot handlers such as the `@crustjs/progress` spinner defer to Core. A caller signal keeps its own abort reason. When work throws that reason, an `AbortError` exits 130 and other errors render and exit 1. Effect signal interruption instead becomes an `AbortError` regardless of the caller's reason. `run()` and `handle.run()` take `InvocationOptions` (`stdout`/`stderr` sinks plus `signal`) as their last argument. New exported types: `InvocationOptions`, `ExecuteOptions`.

- [#416](https://github.com/chenxin-yan/crust/pull/416) [`5183e78`](https://github.com/chenxin-yan/crust/commit/5183e78b60f263b4da820d3214863ef715d3dca4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Builder clones now share their immutable flag-spelling entries instead of re-creating each one, reducing allocations when chaining builder methods, extending with Extensions, and preparing an invocation. Parsing behavior is unchanged.

- [#417](https://github.com/chenxin-yan/crust/pull/417) [`2835c5b`](https://github.com/chenxin-yan/crust/commit/2835c5b1d2df03585c58c579d50e0ef6298138a0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Builder methods (`.flags()`, `.args()`, `.use()`, `.provide()`, `.action()`, `.extend()`, `.add()`, `.command()`) now copy only the command-node containers they change and share the rest with the source builder, so building a CLI allocates less. Builders stay immutable: the source builder is never affected by derived ones.

- [#418](https://github.com/chenxin-yan/crust/pull/418) [`cac21ad`](https://github.com/chenxin-yan/crust/commit/cac21ad6c9a57423aabf048cd3bf25223d52a1ae) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Flag parsing no longer allocates and discards a `util.parseArgs` option descriptor for every short flag spelling; the accepted spellings and parsed values are unchanged.

- [#415](https://github.com/chenxin-yan/crust/pull/415) [`b02c2af`](https://github.com/chenxin-yan/crust/commit/b02c2af97addd3e7064dff2155d6bf3b2a27c6cd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Preparing a command tree no longer builds an intermediate snapshot when no registered Extension defines `sections`, making fresh invocations and `Crust.snapshot()` cheaper for apps without section callbacks. Section callbacks, help output and snapshots are unchanged.

- [#421](https://github.com/chenxin-yan/crust/pull/421) [`05603c9`](https://github.com/chenxin-yan/crust/commit/05603c9049edc0f0c7f74e6e22b8a69ecfe02dd6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Invocations no longer project the resolved command's snapshot a second time; `ctx.command` is now the very subtree object found inside `ctx.rootCommand` (previously a structurally equal but distinct copy), and equals `ctx.rootCommand` for the root command.

## 0.3.3

### Patch Changes

- [#413](https://github.com/chenxin-yan/crust/pull/413) [`63ef15c`](https://github.com/chenxin-yan/crust/commit/63ef15c2a009c87cc568d1eab2d1011332417057) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Finished Bun and Node CLI bundles (built by `crust build`) no longer include the `CRUST_INTERNAL_SNAPSHOT_PATH` snapshot/build-hook protocol: the bundle is smaller and dispatches normally even when that variable is set. Source entries run by `crust build` and Deno binaries are unchanged.

## 0.3.2

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/utils@0.1.0

## 0.3.1

No changes in this release.

## 0.3.0

### Minor Changes

- [#386](https://github.com/chenxin-yan/crust/pull/386) [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ### @crustjs/crust
  
  `crust build` now stages publishable npm packages in `.crust/`, replacing that tree on each staged build. Node produces a root-only package with a self-contained `bin/<command>.js` bundle; Bun and Deno produce a root launcher plus platform packages. Deno's Linux targets are glibc-only. The staged CLI runs locally, and `crust publish` publishes the same tree using `.crust/manifest.json`.
  
  `crust build` keeps four flags: `--target` (repeatable; canonical names or `host` for this machine, deduplicated), `--env-file`, `--validate/--no-validate`, and `--minify/--no-minify`. Removed `--package`, `--stage-dir` (build and publish), `--outdir`, `--name`, `--resolver`, `--outfile`, `--runtime`, `--entry`, `--bun-plugin`, and the raw `dist/` multi-binary layout with `cli`/`cli.cmd` shell resolvers. For a single binary on Bun or Deno, run `crust build --target host` and take `.crust/<platform>/bin/<command>-<target>`; Node accepts no `--target` and always produces `.crust/root/bin/<command>.js`. `.crust/manifest.json` is the index.
  
  Build configuration lives in one `package.json` block; unknown keys under `crust` are an error:
  
  ```json
  {
    "bin": { "my-cli": "src/cli.ts" },
    "crust": {
      "runtime": "bun",
      "bunPlugins": ["@opentui/solid/bun-plugin"],
      "include": ["templates"]
    }
  }
  ```
  
  Runtime selection follows `crust.runtime`, then inference: `deno.json`/`deno.jsonc` selects Deno; `@types/node` without `@types/bun` selects Node; otherwise Bun. Builds report the selected runtime and its source. `crust.bunPlugins` lists Bun bundler plugin modules: bare names resolve from `node_modules`, paths from the project root, each default-exporting the plugin; Deno rejects it. `crust.include` copies asset directories alongside Extension artifacts into the root package and each platform package's `bin/`. Every bundle defines `process.env.CRUST_INTERNAL_BUILD` as `"1"`; the name is reserved and reads of it are replaced at build time.
  
  `@crustjs/crust` ships a JSON schema for the `crust` block at `node_modules/@crustjs/crust/schema/package.json` (extending SchemaStore's package.json schema) for editor completion; point `"$schema"` at it in `package.json`.
  
  `crust publish` keeps `--tag`, `--dry-run`, and `--registry`; removed `--access` and `--verify`. Staged metadata is always verified. npm reads `publishConfig.access` from each staged `package.json`, so scoped public packages need `publishConfig.access: "public"` in `package.json` (copied into every staged package). `npm publish` runs inside each `.crust/<package>` directory, so a project-level `.npmrc` is not read; use trusted publishing, `NPM_CONFIG_USERCONFIG`, or `~/.npmrc`.
  
  ### create-crust
  
  Replaced the distribution-mode prompt and `--distribution` with a runtime prompt and `--runtime bun|node|deno`. All templates explicitly set `crust.runtime`, point `bin` at `src/cli.ts` (which starts with the runtime's shebang: `#!/usr/bin/env bun`, `#!/usr/bin/env node`, or `#!/usr/bin/env -S deno run -A`, so `npm link` runs the source), and use `build` (`crust build`), `release` (`crust publish`), and `start` (the staged `.crust/root/bin/<name>.js` entry). Removed the old `package`, `publish`, and `prepack` scripts and `files` field; `.crust` is gitignored.
  
  Templates use runtime-specific TypeScript settings, JSON import attributes, and script-runner instructions. `@crustjs/core` and `@crustjs/extensions` are dependencies; `@crustjs/crust` is a development dependency.
  
  Generated `package.json` files start with `"$schema": "./node_modules/@crustjs/crust/schema/package.json"` so editors complete and validate the `crust` block.
  
  `create-crust` itself now ships as a Crust-built Node bundle, with templates staged through `crust.include` and located through `resolveArtifactDir("templates")`.
  
  ### @crustjs/core
  
  Added `resolveArtifactDir(name)` for top-level artifact directories: beside the executable in compiled Bun/Deno binaries, beside `bin/` in Crust-built Node bundles, under the entry's isolated hook output directory while `crust build` prepares the Command Snapshot (so sections evaluated during the build see what earlier Extension build hooks wrote), or under `.crust/root/` at the real entrypoint's nearest package root when running from source. It computes the path without checking whether the artifact directory exists.
  
  ### @crustjs/skills
  
  Removed `SkillOptions.distDir` and the previous skill-source fallback logic. Packaged skills now come from `resolveArtifactDir("skills")`; remove `distDir` from your configuration and run `crust build`. Missing or empty packaged skills produce a build-first diagnostic, rendered as a note in help rather than failing help.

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

- [#376](https://github.com/chenxin-yan/crust/pull/376) [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `app.at(path)`, which returns a typed `CommandHandle` bound to one command. `handle.run(input?, io?)` accepts the same structured input and IO as `app.run(path, ...)` with the path already applied, so a subcommand can be re-exported as a typed library function or handed to other commands and test helpers. Unknown paths throw `COMMAND_NOT_FOUND` eagerly from `at()`.

### Patch Changes

- [#377](https://github.com/chenxin-yan/crust/pull/377) [`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Adapter hook: expose bag sources and instance factory. Context bags carry their sources under the non-enumerable `contextSources` symbol, and Context instances expose their defining `factory`.

- [#390](https://github.com/chenxin-yan/crust/pull/390) [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve source-linked command artifacts from the real entrypoint package instead of the consumer package. Preserve existing compiled and bundled artifact lookup.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Improve positional type capacity with accumulator duplicate-name scanning. Fifty and one hundred chained arguments now support action inference and typed run inputs while preserving duplicate and union semantics; this is not a compiler-speed claim.

- [#392](https://github.com/chenxin-yan/crust/pull/392) [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject statically known invalid members of a name union even when another member is an open template, such as `` "" | `mode-${string}` `` or `` "__proto__" | `mode-${string}` ``. Applies to command names, command aliases, `.as()` renames, argument names, and flag names, short flags, and aliases. Open members remain runtime-checked and still keep attachment records open. `.add(cond ? a : b)` no longer rejects a definition union whose variants alias each other's canonical name (`a` named `x` with alias `y`, `b` named `y` with alias `x`); each variant is compared with its own aliases only.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Preserve action-local Context value obligations after binding. Incompatible inherited shadowing is still allowed before an action; compatible replacements and independent descendant shadowing remain valid. Previously accepted replacements that invalidate a stored action now fail typechecking.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix prototype-named flag and positional binding, and await foreign-realm Standard Schema validation without changing synchronous custom-parser payloads.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten Extension hook flag inference: uncertain scopes may omit defaults, uncertain collections expose raw values, and optional schema multiplicity includes arrays. Previously unsafe scalar assumptions now require narrowing.

- [#376](https://github.com/chenxin-yan/crust/pull/376) [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix typed `run()` paths through siblings registered by one variadic `.add(a, b)` call: each path now narrows to its own command's input and result instead of the union of every sibling's shape.

- [#375](https://github.com/chenxin-yan/crust/pull/375) [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prevent variadic calls on conditional builder unions from silently losing input validation and inferred value types. `.provide()`, `.use()`, and `.add()` reject failed input inference, while allowing explicit input tuples that pass validation. `.flags()`, `.args()`, and `.extend()` reject incompatible union signatures.
  
  Use lightweight input defaults for Context and command registrations to avoid repeated whole-builder type instantiations on large command trees. Unconditional chains, identical-branch unions, and non-variadic methods are unchanged; no runtime change.

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

## 0.2.0

### Minor Changes

- [#360](https://github.com/chenxin-yan/crust/pull/360) [`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attribute files returned by Extension build hooks to their Extension ids, transport the Build Report to `crust build`, and print a concise per-hook artifact summary before compilation.

- [#361](https://github.com/chenxin-yan/crust/pull/361) [`38e7298`](https://github.com/chenxin-yan/crust/commit/38e7298954c60ec0a45dcfa830b515b2bc32ece0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Replace the separate command recipe builder interface with a capability-typed `Crust`, keeping root-only operations uncallable in recipes across fluent chains.

- [#366](https://github.com/chenxin-yan/crust/pull/366) [`59b8ec6`](https://github.com/chenxin-yan/crust/commit/59b8ec6ae3eae3da450d3297e375fee057296379) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `defer(cleanup)` to Context setup. Cleanup registered with `defer` runs after post-run hooks in reverse registration order, including when the action or a later step of the same setup throws, so a value no longer needs a `[Symbol.dispose]` method to release what setup opened. Returned disposable values are still disposed automatically. Calling `defer` after setup has settled throws a `DEFINITION` error.
  
  ```ts
  // before
  defineContext("database", () => {
    const db = open();
    return { ...db, [Symbol.dispose]: () => db.close() };
  });
  
  // after
  defineContext("database", ({ defer }) => {
    const db = open();
    defer(() => db.close());
    return db;
  });
  ```

- [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking API revamp: replace plugin-driven builders with reusable commands, Contexts, and Extensions.
  
  - **Definitions and composition:** `defineCommand(name, config, recipe)` creates an inert reusable command attached with `.add(...definitions)`; `.as(name)` reuses it under another name. Root-only `.command(name, recipe)` remains inline sugar, but `.command(builder)`, `.sub()`, and `.meta()` are removed. Root metadata moves to `new Crust(name, { description, version, usage, sections })`; `version` is rejected in reusable command configs. `defineFlag` and `defineArg` create named definitions: use accumulative `.flags(...defs)` and `.args(...defs)` instead of records and tuples. Every positional argument now requires a core `type` or Standard Schema `schema`.
  - **Extensions replace plugins:** attach `defineExtension(defineExtensionId("acme:feature"), config)` with `.extend(...extensions)` instead of `.use(plugin)`. `defineExtension(id, factory)` returns a callable `ExtensionFactory` with shared `.id`. Named `hooks` replace middleware and builder lifecycle handlers: `preRun(ctx)` can return `ctx.finish()`, `postRun(ctx, outcome)` runs in reverse Extension order after settlement, and `onError(error, ctx)` returns `true` after rendering an `execute()` failure. Extension flags are readonly arrays of named definitions; `recursive` defaults to `true`. Commands contributed by Extensions use `defineCommand()`.
  - **Contexts:** `defineContext(name, { flags?, uses? }, setup)` declares a lazy dependency. Applications supply `.provide(...instances)`, commands demand `.use(...factories)`, and Contexts/Extensions declare dependencies with `uses`. Actions access values through `ctx`; `.of(value)` supplies dependency-free test doubles. Contexts dispose through `Symbol.dispose`/`Symbol.asyncDispose` in reverse construction order. `FlagDef.inherit` is removed: use Context-owned flags or recursive Extension flags to reach subcommands.
  - **Actions and execution:** `.action(handler)` replaces `.run(handler)`; repeating `.action()` replaces the handler. Action contexts expose lazy `ctx`, `stdout`/`stderr`, and `command`/`rootCommand` snapshots. `.run(path, input?, io?)` invokes a command programmatically with quiet captured output and returned failed outcomes. `.execute({ argv?, io? })` renders failures, sets `process.exitCode`, and now resolves to the exit code (`0`, `1`, or `130`) rather than `void`. Cancellation uses `AbortError`, is offered to `onError`, and stays silent when unclaimed. Handled failures expose the rendering Extension's id in `InvocationOutcome.by`; fallback rendering leaves it undefined. `onError` settles before `postRun`, and Contexts remain available through both hooks.
  - **Typed invocation:** `run()` infers command paths, arguments, flags, and action results. It binds structured input directly, without producing argv; only own argument/flag properties count as supplied. JSON and URL values retain identity; JSON inputs accept named interfaces, readonly arrays, and tuples when recursively JSON-compatible at the type level. Extension hooks see the command path only in `argv`. `RunOutcome` always carries captured `stdout`/`stderr` and is `completed` with the typed `result`, `finished` with the finishing Extension's `by` identity, or `failed` with the original escaping `error`. Statically declared Extension commands/flags participate in inference; dynamic contributions remain runtime-only. Literal string `choices` narrow result types unless `parse` supplies its own output type.
  - **Validation and errors:** arg/flag definitions accept Standard Schema through `schema`, replacing `@crustjs/validate`. Compile-time `FIX_*` diagnostics reject invalid names, aliases, defaults, variadic placement, schema combinations, async parsers, section audiences, and dependency graphs; dynamic definitions fail with `DEFINITION` at composition. `CrustError` codes are `DEFINITION`, `PARSE`, `VALIDATION`, and `COMMAND_NOT_FOUND`; `CONFIG` and `EXECUTION` are removed, and action/Context failures pass through unwrapped. `DEFINITION` and `PARSE` gain structured details (`DefinitionErrorDetails`, `ParseErrorDetails`); `COMMAND_NOT_FOUND.details.parentCommand` becomes a `CommandSnapshot`. `toJSON()` and `CrustErrorJson` are added.
  
  **Parser and routing**
  
  - Undeclared positionals now fail with `VALIDATION` instead of being discarded. Declare a variadic argument for open-ended input, or read opaque `rawArgs` after `--`.
  - Boolean negation accepts every long alias (`--no-<alias>`); negating a `noNegate` flag through any spelling fails with `PARSE`.
  - Routing skips known flags and their values before subcommands, including aliases, inline values, and bundled short booleans. Recursive flags bind to the selected child (`app --help sub` shows child help). A flag before a subcommand that the child cannot accept fails with an explanatory `PARSE` error. Unknown flags and `--` still stop routing.
  - Missing or invalid flag values report Node's descriptive `PARSE` message naming the flag instead of `Failed to parse command arguments`.
  - Tokens such as `constructor` and `__proto__` report `COMMAND_NOT_FOUND` instead of crashing; `details.available` lists only visible sibling commands.
  
  **Snapshots, sections, and public types**
  
  - `await app.snapshot()` replaces `prepareCommandTree()` with a frozen `CommandSnapshot`. Commands and Extensions can contribute plain-text documentation sections. Sections reach every renderer by default; `only`/`except` select audiences using factories, `ExtensionId` values, or factory statics such as `help.id`. The `crust:` prefix is reserved by convention. `CommandSection`, `CommandSectionInput`, `SectionAudience`, `SectionConsumer`, and arg/flag snapshot types are exported; `FlagSnapshot.negatable` exposes parser policy.
  - New `@crustjs/core/tooling` exports `buildCommandDocumentation`, `formatDefault`, `formatDescription`, `isListed`, `sectionsFor`, `visibleSectionsFor`, documentation types, and the build protocol constants `SNAPSHOT_PATH_ENV`/`BUILD_OUT_DIR_ENV`. Extensions can declare `build(ctx)` with an `ExtensionBuildContext` containing the root snapshot and absolute output directory.
  - Removed root exports: `parseArgs`, `validateParsed`, `resolveCommand`, `CommandRoute`, `CommandNode`, `CrustPlugin`, `PluginMiddleware`, `SetupActions`, `SetupContext`, `MiddlewareContext`, `VALIDATION_MODE_ENV`, `VALIDATION_FORCE_EXIT_ENV`, `ValidateVariadicArgs`, `ValidateNoPrefixedFlags`, `ValidateFlagAliases`, `ValidateCrossCollisions`, `Resolve`, `ResolveBaseType`, `InferArgs`, `InferFlags`, `InheritableFlags`, and `EffectiveFlags`. Build integrations use the new snapshot protocol instead of `CRUST_INTERNAL_VALIDATE_*`.
  - Prefer inference over positional `Crust` generic annotations: the generic parameters have changed. Exported command, Context, Extension, and run-input/result types name the new contracts. `Crust._types` (`flags`, `args`, `ctx`, `tree`, `shape`) is a supported type-level seam with no runtime value.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Make core `run()` quiet and captured by default. Every `RunOutcome` includes `stdout` and `stderr`; completed outcomes carry the typed action result, finished outcomes identify the Extension, and failed outcomes retain the original escaping error and partial output after cleanup. Invocation failures now resolve to `failed` instead of rejecting. Optional IO callbacks forward live output once while retaining capture. `execute()` remains the streaming terminal adapter with error presentation and exit codes.
  
  Remove `captureRun` and `CapturedRun` from `@crustjs/testing`: call `app.run(path, input)` directly. Keep `captureExecute` for terminal semantics. `runInteractive` explicitly propagates failed core outcomes through `done` and `waitFor`, including primitive thrown values.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Default `ExtensionFactory` dependency, provider, flag, and command parameters to closed contribution sets. Published factories can now omit empty trailing type arguments; explicitly use the broad upper-bound type for namespaces that must remain open.

- [#354](https://github.com/chenxin-yan/crust/pull/354) [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add curried, extension-owned root metadata requirements with defineExtension<"version">()(id, configOrFactory). Required keys refine hook and artifact snapshots and are checked by strict TypeScript when installing extensions. version() now requires guaranteed root version metadata unless an explicit string or lazy provider is supplied; remove its runtime missing-version error. Keep ordinary defineExtension calls unchanged and put scaffold versions in root metadata. Root metadata now rejects statically known extra keys on pretyped objects as well as fresh literals; generic wrappers must also establish that their metadata contains only root keys.

- [#359](https://github.com/chenxin-yan/crust/pull/359) [`37a4ae1`](https://github.com/chenxin-yan/crust/commit/37a4ae15d7cc635406ad2f7643afaad6d7391e75) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Merge documentation sections with the same exact title after audience filtering, preserving their first position and joining bodies with a single newline.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatically validate observable constraints at authoring, preparation, deferred definition consumption, and invocation. Dynamic names and collections use the same APIs; spread collections into variadic builder methods. Consume deferred Extension factory/section results when produced and verify declared Context availability without constructing Contexts.
  
  Keep known invocation contracts strict: literal choices, required fields, supplied positional prefixes, nonempty required variadics, value kinds, and command paths retain compile-time checking. Fresh object literals reject typo keys alongside valid required fields; standard structural assignability still permits extra keys on predeclared objects. Schemas and custom parsers retain raw input contracts independently of their action output types.
  
  A bare `Crust` has an empty argument tuple. Prefer inferred authoring builders; `AnyCrust` is a completed-app inspection/invocation view with broad input and an unknown action result, not authoring authority. Dynamic/open shapes retain independently known fields, and uncertain unions retain conservative obligations. Broad string names work without wrappers; known-invalid union members remain rejected.
  
  Own normalized structural definition arrays without cloning JSON, URL, schema, callback, or Context-option payloads. Preserve Context/Extension defining data through structural copies, lazy setup, once-per-invocation resolution, replacement ordering, preRun/finish ordering, and cleanup. Keep static duplicate checks that protect earlier typed consumers; supported dynamic replacements retain last-write-wins. Supplied removed flag keys fail binding, but omitting a retired defaulted flag can still leave an earlier action observing undefined.
  
  Preserve TypeScript-owned metadata, dependency, and callback-value demands, including conditional/nested providers used by descendant hooks. Recipe-local duplicate Context checks use actual local providers rather than inherited/demanded names, allowing compatible local provisioning while rejecting incompatible values and repeated local providers. Preserve precise static Extension contributions and migrate configurable Completion/Skills callers to ordinary composition.

### Patch Changes

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `.provide()` now rejects a broad-named provider whose value type does not satisfy a dependency declared by a later provider, including when a known literal provider sits beside an unknown broad provider (`FIX_DEPENDENCY_TYPE`). Previously these mismatches compiled and surfaced only as runtime `TypeError`s.

- [#353](https://github.com/chenxin-yan/crust/pull/353) [`72b462e`](https://github.com/chenxin-yan/crust/commit/72b462e110c421ce453b7a2f81ef0e284f908607) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce redundant child-map copying during command registration, accumulating variadic additions in one private map while preserving eager materialization and immutable builders.

## 0.0.19

### Patch Changes

- Updated dependencies [e298f11]
  - @crustjs/utils@0.0.3

## 0.0.18

### Patch Changes

- 0dc69b1: Introduce `@crustjs/utils`, fold in `@crustjs/schema-utils`, dedupe `resolveSourceDir`, and switch validated helpers to explicit Standard Schema-backed validation.

  **`@crustjs/utils` (new, `0.0.1`)** — Pre-stable; public surface may change without notice until `0.1.0`. Pin to an exact version if depending externally.

  - `resolveSourceDir(input: string | URL): string` for three-mode source-directory resolution (`file:` URL via `fileURLToPath`, absolute path via `path.resolve`, or relative path resolved from the nearest `package.json` walking up from `process.argv[1]`).
  - `@crustjs/utils/schema` subpath exposes Standard Schema boundary assertions, issue normalization, and type aliases (`assertStandardSchema`, `isStandardSchema`, `formatPath`, `normalizeStandardIssues`, `normalizeStandardPath`, plus `StandardSchema` / `InferInput` / `InferOutput` / `ValidationIssue`). Internal-only — **not part of the public Crust API** and may change without a deprecation cycle. Use `@crustjs/validate` instead.
  - `@crustjs/utils/schema` is core-free shared infrastructure; package-specific APIs wrap errors at their own boundaries.

  **`@crustjs/schema-utils` removed.** The standalone workspace package is gone; its surface lives at `@crustjs/utils/schema`. The published `@crustjs/schema-utils@0.0.1` artifact on npm will be deprecated separately.

  **`@crustjs/core`, `@crustjs/validate`, `@crustjs/store` — raw schema-backed validation.** Vendor-specific schema introspection is removed; validated helpers now use Standard Schema validation over parsed values. `arg()`, `flag()`, and `field()` no longer infer type, requiredness, descriptions, multiplicity, or defaults from Zod/Effect internals. Missing values are passed to validation as `undefined`, so schema `.optional()` and `.default()` behavior applies naturally at runtime.

  - Validated positional args can omit parser `type`; they validate the raw positional string (or string array for variadic args) through the schema.
  - Validated CLI flags must declare parser `type` because it defines CLI grammar/token ownership: boolean flags do not consume a value, while string/number flags consume `--flag value` / `--flag=value`. Schemas validate and transform after parsing.
  - Descriptions must now be supplied through Crust options.
  - The internal `@crustjs/utils/schema` introspection exports (`inferOptions`, `extractDefault`, and related types) were removed.
  - This is a public behavior change for metadata-driven parser/help/store consumers: add explicit Crust metadata (`type`, `multiple`, `description`, `default`, etc.) where that metadata is still needed.

  **`@crustjs/create`, `@crustjs/skills` — internal dedup onto `resolveSourceDir`.** Public signatures and behavior of `createProject()` and `installSkillBundle()` are unchanged, but the wording of three thrown `Error` messages now comes from the shared helper:

  - `"Template URL must use file: protocol, got ..."` / `"Bundle URL must use file: protocol, got ..."` → `"sourceDir URL must use file: protocol, got ..."`
  - `"Could not resolve relative template path ..."` / `"Could not resolve relative bundle path ..."` → `"Could not resolve relative sourceDir ..."` (both `process.argv[1]` unset and missing-`package.json` variants)

  Consumers that match on `Error.message` text from these three failure modes will need to update their patterns. All other thrown messages (`Template directory does not exist`, `Template path is not a directory`, path-traversal rejection, `Bundle source directory does not exist`, missing `SKILL.md`, destination-conflict, etc.) are unchanged.

  The `@internal`-tagged `resolveBundleSourceDir` export from `@crustjs/skills/bundle` was removed. It carried `@internal` JSDoc and was undocumented (exported only for direct unit-test access); its behavior is preserved by `resolveSourceDir` from `@crustjs/utils`.

- d08439a: Internal refactor: `ValueType`, `ResolvePrimitive`, and number coercion now use shared `@crustjs/utils` primitives with no consumer-visible behavior change.
- c4d2b22: Extend `ValueType` with `"url"`, `"path"`, and `"json"` (resolving to `URL`, absolute `string`, and `unknown`). Add a `parse?: (raw: string) => unknown` escape hatch on `StringFlagDef`/`StringMultiFlagDef`/`StringArgDef`; every non-string variant declares `parse?: never`, so misuse is rejected at compile time. Async `parse` functions are rejected at command setup via a new `CONFIG` error code. Fix: when `parse` is set and argv is absent but `default` is present, `parse(String(default))` now runs so the runtime value matches the inferred type. **Behavior change:** `choices` on string flags/args is now enforced at parse time (previously hint-only); raw argv is validated against `choices` before any `parse` transform runs.
- c4d2b22: Review-driven follow-ups to the value-type and parse-escape-hatch work:

  - `type: "path"` flag/arg defaults now run through `coercePath` so omitting the flag yields the same absolute path users get when they pass it on the command line (`{ type: "path", default: "./dist" }` previously returned the raw relative string).
  - `choices` is now validated against `default` values in both the parse and non-parse default branches, mirroring argv-side enforcement so `{ choices: ["a","b"], default: "z" }` can't be silently accepted while `--flag z` throws.
  - Re-export the documented `Resolve<T>` and `ResolveBaseType<F>` type helpers from `@crustjs/core` so consumers can `import type { Resolve, ResolveBaseType } from "@crustjs/core"` as the API reference shows.

- Updated dependencies [0dc69b1]
- Updated dependencies [d08439a]
  - @crustjs/utils@0.0.2

## 0.0.17

### Patch Changes

- b87e0ee: Add `choices` to `FlagDef`/`ArgDef` and `hidden` to `CommandMeta`.

  Two purely-additive optional fields on the `@crustjs/core` public type surface:

  - **`choices?: readonly string[]`** on string-typed flag and arg variants
    (`StringFlagDef`, `StringMultiFlagDef`, `StringArgDef`) — a static enum of
    valid values for the flag/arg.

    ```ts
    flags: {
      target: { type: "string", choices: ["browser", "bun", "node"] },
    }
    ```

    `choices` is a **hint for tooling** consumed by shell-completion tooling
    to emit static value candidates and may be consumed by future opt-in
    validation. It is **NOT** enforced at parse time in this version: passing
    a value outside `choices` does not throw, the value is still parsed as a
    string and delivered to your handler. Validate explicitly inside your
    handler if you need runtime rejection today. Adding `choices` to
    number/boolean variants is a compile-time error.

  - **`hidden?: boolean`** on `CommandMeta` — omits a command from any
    tooling that enumerates the command tree for users (help output, man
    pages, skill descriptors, completion candidate lists, etc.).

    ```ts
    meta: { name: "__complete", hidden: true, description: "Internal" }
    ```

    Listing-only: the command stays fully invocable by name (or alias),
    routing is unchanged, and it can still surface through tooling that
    looks up specific commands rather than enumerating the tree (e.g.
    `didYouMeanPlugin`). The default `helpPlugin` (in `@crustjs/plugins`)
    follows this contract today; first-party generators and custom
    renderers should too.

  Both fields are purely additive at the type level — existing code that
  does not set `choices` or `hidden` is unchanged. The parser is
  unmodified.

- f1baa45: Add `aliases` to `CommandMeta`.

  Commands and subcommands can now declare alternative names that resolve to the same command node:

  ```ts
  new Crust("my-cli").command("issue", (cmd) =>
    cmd.meta({ aliases: ["issues", "i"] }).run(() => {})
  );
  // my-cli issue, my-cli issues, and my-cli i all route to the same command
  ```

  The change is purely additive at the type level — existing code that does not set `aliases` is unchanged. `resolveCommand` gains a fast path that scans sibling `meta.aliases` on miss; `commandPath` continues to record the canonical name only, so error messages, help titles, and downstream plugins are unaffected by which alias the user typed. `CrustError("COMMAND_NOT_FOUND")`'s `details.available` keeps its canonical-only contract — alias-aware consumers (e.g. `didYouMeanPlugin`) read aliases directly from `details.parentCommand.subCommands`.

  Alias collisions are eagerly rejected at registration time with `CrustError("DEFINITION", …)`. Plugin-installed subcommands (via the `addCommand` setup action) get the same check and are skipped with a warning if their canonical name or any alias collides — mirroring how a colliding canonical name was already handled. `validateCommandTree` re-runs the full check against the final tree. An alias may not equal the command's own canonical name, any sibling's canonical name, or any sibling's alias; aliases must be non-empty, contain no whitespace, and not start with `-`.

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

- 9db2613: Make build-validation mode safe for in-process callers.

  `Crust.execute()` no longer calls `process.exit()` when only
  `CRUST_INTERNAL_VALIDATE_ONLY=1` is set — it now runs the validation
  pipeline, surfaces errors via stderr and `process.exitCode`, and returns
  like the rest of `.execute()`'s error paths. Process termination is
  opt-in via the new `CRUST_INTERNAL_VALIDATE_FORCE_EXIT=1` env var, which
  `crust build`'s `validateEntrypoint()` sets on its spawned subprocess.

  For end users there is no change: `crust build` now sets both env vars on
  its validation subprocess, preserving the existing behavior of skipping
  entrypoint code after `await app.execute()` during the build check.
  Tests and embedders that need to exercise the validation pipeline can
  now do so without being terminated.

## 0.0.16

### Patch Changes

- def425e: Restrict `noNegate` to boolean flag types only

  Moved `noNegate` from the shared `FlagDefBase` interface to `BooleanFlagDef` and `BooleanMultiFlagDef`. Setting `noNegate` on a non-boolean flag (e.g. string or number) is now a compile-time error instead of being silently ignored at runtime.

## 0.0.15

### Patch Changes

- 5e0afa4: Fix inherited flags not being applied to subcommand trees injected by plugins. The help flag (`-h`) now correctly inherits into plugin-added subcommands.

## 0.0.14

### Patch Changes

- f78b327: Decouple parsing from validation: `parseArgs()` is now a pure parse+coerce function that never throws for missing required values. A new `validateParsed()` function handles required-value constraints separately. This fixes `--help` showing an error instead of help text when required args are missing.

## 0.0.13

### Patch Changes

- 6dea64c: Handle Ctrl+C prompt cancellations more gracefully. Prompt rendering now moves to a fresh line on cancel, and `Crust.execute()` treats `CancelledError` as a silent user abort with exit code `130` instead of printing `Error: Prompt was cancelled.`.

## 0.0.12

### Patch Changes

- b8ebfa4: Refine skill plugin ergonomics and tighten core public API boundaries.

  - `@crustjs/skills`:

    - `skillPlugin` now uses `command?: string` (default: `"skill"`) instead of `boolean | string`.
    - `skillPlugin` option `scope` was replaced with `defaultScope`.
    - Interactive scope selection now prompts for `project`/`global` only when `defaultScope` is not provided; non-interactive fallback is `global`.
    - Auto-update now checks both `project` and `global` install paths for the current cwd and reports scope in update messaging.
    - Added `skill update` subcommand for manual update-only runs.

  - `@crustjs/core`:
    - Removed `createCommandNode` and `computeEffectiveFlags` from the root `@crustjs/core` export surface.
    - High-level `Crust` builder usage is now the recommended path for command construction.

## 0.0.11

### Patch Changes

- 9f81bcc: Preserve effective flag typing across `Crust` builder chains by carrying an internal `Eff` generic, and short-circuit `EffectiveFlags` for wide inherited flag types to reduce TypeScript type-check overhead.
- 72ea166: Reduce TypeScript type-check overhead in large projects by removing compile-time inherited/local flag cross-collision validation from `Crust#flags()`. Runtime collision checks remain in argument parsing and command-tree validation.

## 0.0.10

### Patch Changes

- 96ca6b2: Adopt the new builder-style command API across core and official packages, including inherited flags, lifecycle hooks, plugin usage, and command metadata improvements. Update related tooling, templates, and documentation to align with the new command authoring flow.

## 0.0.9

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- e3624b2: Add pre-compile validation to `crust build`. Before compiling, the build command now spawns your entry file in a validation-only subprocess to check the full command tree (including plugin-injected flags and subcommands) for definition errors such as flag alias collisions and reserved `no-` prefix misuse. Disable with `--no-validate`.

## 0.0.8

### Patch Changes

- 384e2a9: Add `addSubCommand` to plugin `SetupActions`, allowing plugins to inject subcommands during setup. User-defined subcommands take priority over plugin-injected ones. `Command.subCommands` is now always initialized (non-optional).

  Redesign `@crustjs/skills` from a build-time CLI tool into a runtime plugin. `skillPlugin()` handles auto-update of installed skills and optionally registers an interactive `skill` subcommand via `addSubCommand`. Skill metadata (name, description) is derived from the root command — only `version` needs to be supplied. Remove `createSkillCommand` and `SkillCommandOptions` from public API.

## 0.0.7

### Patch Changes

- 1364768: Harden boolean flag parsing by reserving the `no-` prefix for canonical negation only: reject `no-`-prefixed flag names/aliases at definition time, disallow `--no-<alias>` in favor of `--no-<canonical>`, and return clearer parse errors for invalid boolean value assignment forms like `--flag=true`.

## 0.0.6

### Patch Changes

- 8c23587: Add `@crustjs/validate` package with Zod 4 and Effect schema-first validation for CLI commands.

  `defineZodCommand` uses Zod schemas as the single source of truth — parser definitions, help text, runtime validation, and handler types are all derived from the schemas. Includes `arg()` and `flag()` DSL helpers, compile-time variadic/alias validation, and structured `CrustError("VALIDATION")` errors.

  Core changes: export `ValidateFlagAliases` and `ValidateVariadicArgs` utilities, add `ValidationErrorDetails` type to `VALIDATION` error code, and generalize compile-time validation types to work with any record/tuple shape.

## 0.0.5

### Patch Changes

- 8e0b48a: Fix published package metadata containing unresolved workspace and catalog protocols by switching to bun publish

## 0.0.4

### Patch Changes

- 115d396: revamp type system for args and flags for better UX when working with defineCommand
- 9b951e9: fix alias collision error message to use correct prefix for multi-letter aliases
- bdd101f: improve compile-time validation errors to show per-item granularity with descriptive branded properties
- dcc258c: switch to use literal string for flags and args types

## 0.0.3

### Patch Changes

- Update domain to crustjs.com, update dependencies, add homepage, and remove flaky cross-compilation tests
