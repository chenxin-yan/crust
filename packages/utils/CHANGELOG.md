# @crustjs/utils

## 0.7.0

### Minor Changes

- [#1125](https://github.com/chenxin-yan/crust/pull/1125) [`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineError(code, make)` from `crustjs` to create application errors with typed arguments and narrow them with `instanceof`. `--json` shows the code, message and optional JSON details without exposing the cause. Errors default to exit status 1 unless you specify an integer from 1 to 255.
  
  `@crustjs/utils/json` now exports `isErrorCode(value)` to check the same code syntax as `errorCode(error)`.

## 0.6.1

### Patch Changes

- [#1102](https://github.com/chenxin-yan/crust/pull/1102) [`9ba47b3`](https://github.com/chenxin-yan/crust/commit/9ba47b3de3efc43a412ee63a52514e4da49b629e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Avoid looking up `node:fs` for every chunk written to stdout or stderr on non-Windows platforms.

## 0.6.0

### Minor Changes

- [#998](https://github.com/chenxin-yan/crust/pull/998) [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `--json` no longer asks questions, even on a terminal. Supply required arguments and flags, and pass `--yes` explicitly when a command requires confirmation. Missing required input produces a JSON validation error on stderr and exits 2 before the action runs.
  
  Renderers can set `interactive: false` to disallow prompts. `canPrompt()` respects this restriction, including in nested terminal scopes. Ask questions after renderer selection, not in `setup`. Programmatic `run()` never prompts. In a non-interactive scope, `runTui()` rejects with `NonInteractiveError` before opening the full-screen UI.

## 0.5.1

### Patch Changes

- [#902](https://github.com/chenxin-yan/crust/pull/902) [`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Avoid copying argv at each routing step. Prepare flag checks and Extension hook lists once per command tree, and create the snapshot projector only when an invocation reads a command. `execute()` with injected streams now also reports cancellation when a signal arrives during synchronous work.

## 0.5.0

### Minor Changes

- [#821](https://github.com/chenxin-yan/crust/pull/821) [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/core/tooling` no longer exports `isInstalledCommandName()`, `INSTALLED_COMMAND_NAME_RULE` or `formatDefault()`, and none of the three has a public replacement. Core never used the name rule: it checks the file and package names `crust build`, `create-crust`, shell completion and man pages write. The Crust packages now share it through `@crustjs/utils`, an internal package that `@crustjs/man` and `@crustjs/completion` gain as a dependency. The rule itself is unchanged and the `crust build` documentation states it: letters, digits, `.`, `_`, and `-`, starting with a letter or digit. `formatDefault()` had no caller outside Core; `formatDescription()` still writes a default into a description.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated skill files keep a command, command alias, argument or flag name that contains backticks inside its code span, and so does the `--llms` index for the command usages, arguments and flags it lists: the span is fenced with more backticks than the name holds, so `` a`b `` reads as one name instead of breaking the Markdown. `@crustjs/utils/markdown` exports the helper, `markdownCodeSpan()`, and `markdownFlagSpellings()`, which writes a documented flag's spellings as code spans.

- [#881](https://github.com/chenxin-yan/crust/pull/881) [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a Standard Schema result of `{ issues: [] }` is a failure everywhere, as the Standard Schema specification defines it: only an absent or `undefined` `issues` is success. A schema that returns an empty `issues` list on success must return `{ value }` instead.
  
  - **`@crustjs/core`:** an argument or flag whose schema returns it fails with `VALIDATION` at `flags.<name>` (or `args.<name>`), and the action does not run. Before, the raw value reached the action. `bindText(..., { validate: true })` now refuses it too, and `parseValue()` and an `.output()` schema report it as one line, `Validation failed`.
  - **`@crustjs/utils`:** `normalizeStandardIssues([], prefix)` returns one issue, `{ message: "Validation failed", path }` at the prefix, instead of none.
  - **`@crustjs/prompts`:** a prompt whose `schema` returns it rejects the input with `Validation failed`. Before, the input was accepted.
  - **`@crustjs/store`:** a field whose schema returns it fails with the message `Validation failed` instead of an empty one.
  - **`@crustjs/env`:** a variable whose schema returns it is rejected. Before, its text was returned unvalidated.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A documentation section takes `literal: true` when its body is preformatted lines, such as commands to copy. Help prints it line by line as every section; a man page shows it as a literal display (`.Bd -literal -offset indent`), and generated skills and `--llms` as a fenced code block whose fence is longer than any run of backticks in the body, so no renderer reflows the lines or reads `# …` as a heading. A merged section is literal when any part is. `completion()`'s `Setup` section is literal and no longer limited to help, so man pages, skills and `--llms` show the line to add for each shell too. `@crustjs/utils/markdown` exports `markdownCodeBlock()`. A man page also reads a CRLF line ending in a body as one line break, where the CR used to become a space at the end of the line.

- [#778](https://github.com/chenxin-yan/crust/pull/778) [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.
  
  `canPrompt()` without injected streams now asks file descriptors 0 and 2 as well as `process.stdin` and `process.stderr`, and reports a terminal only when both checks do. Replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, therefore no longer makes it report a terminal when either descriptor is redirected; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.

- [#871](https://github.com/chenxin-yan/crust/pull/871) [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the lock timeout options are spelled like the other timeout options, with the unit. `withLock(path, fn, { timeout })` is now `{ timeoutMs }`, and `credentialStore({ lockTimeout })` from `@crustjs/auth/oauth` is now `{ lockTimeoutMs }`. Defaults and behaviour are unchanged, except that an invalid `lockTimeoutMs` throws `OAuthConfigError` (`invalid-option`) instead of Store's `DEFINITION` error. The old key is ignored, not rejected: TypeScript does not catch every old key; search option builders and spreads too, in TypeScript and JavaScript. The internal `runProcess()` option in `@crustjs/utils/process` is renamed the same way.

- [#870](https://github.com/chenxin-yan/crust/pull/870) [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `@crustjs/utils` is published for the Crust packages' own use. Its `./source` and `./primitive` entries are removed. `BaseValueType` moves: `import type { BaseValueType } from "@crustjs/utils/json"`. `findNearestPackageRoot()`, `tryCoerceNumber()`, `tryCoerceBoolean()` and `ResolvePrimitive` have no public replacement; each had one caller and now lives in it.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `jsonErrorDetails` from `@crustjs/utils/json` is now `errorDetails`, exported from `@crustjs/core`, and the registered symbol it names is `Symbol.for("crustjs.error.details")` instead of `Symbol.for("crustjs.json.errorDetails")`. Import `errorDetails` from `@crustjs/core` instead, or set the new symbol, on an error whose details `json()` should print; an error that sets the old symbol prints without them. `json()` reads, and `@crustjs/openapi`'s `ApiResponseError` sets, the new key.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/json` exports two helpers Crust packages shared by copy: `stringifyJsonValue(value, space?)` copies a value with `parseJsonValue()` and returns that copy with its JSON text, `{ value, text }`, throwing a `TypeError` for a `-0` that `JSON.stringify` would write as `0`; `isPlainObject(value)` accepts an object literal or `Object.create(null)` only.
  
  `parseJsonValue()` now throws a `JsonValueError`, exported beside it and a subclass of `TypeError`, for a value that is not JSON data, and passes on the error a getter in the value throws. It copies nesting of any depth.

### Patch Changes

- [#817](https://github.com/chenxin-yan/crust/pull/817) [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A CLI built with `crust build` that calls `artifactPath()` no longer carries the code that finds artifacts from source, about 500 bytes gzip less.

- [#782](https://github.com/chenxin-yan/crust/pull/782) [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/search` builds its Unicode word-splitting patterns on first use, so a CLI that bundles `search()` or `@crustjs/mcp` starts about 4 M instructions faster on Node when it does not search.

- [#795](https://github.com/chenxin-yan/crust/pull/795) [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `withAmbientTerminalIO()` creates its line-buffered output stream only when a prompt, spinner or other terminal code first reads it, so `run()` and `execute({ io })` calls that use none are faster.

## 0.4.0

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

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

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

- [#715](https://github.com/chenxin-yan/crust/pull/715) [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` copies a directory exactly and writes the files that depend on the user's answers from code, so TypeScript checks what they contain.
  
  ```ts
  import pkg from "../templates/base/package.json" with { type: "json" };
  
  await scaffold({
    copy: artifactPath("templates/base"),
    dest,
    write: { "package.json": `${JSON.stringify({ ...pkg, name }, null, "\t")}\n` },
  });
  ```
  
  - `copy` names the directory to copy. Its files keep their bytes and permission bits: a Latin-1 file is no longer transcoded, an executable script stays executable, and a private file is never readable by others while it is written.
  - `write` maps a path in the new project to its text. It comes after `copy`, so an entry wins over the copied file at the same path and keeps that file's permission bits. A key outside the project throws. A call needs `copy`, `write`, or both; one with neither does not compile.
  - Symlinks in the copied directory are skipped, symlinked directories included: their files are no longer copied.
  - `conflict: "replace"` empties the destination first and keeps `.git`. It refuses a destination that is a filesystem root, in a dry run as well. A destination holding only `.git` counts as empty.
  - `dryRun: true` runs every check and returns the same `{ files }` without writing anything. All checks now run before the first write or deletion: a call with nothing to write, a file inside `.git` (from `write`, the copied directory, or a symlink into it), an unreadable file to copy, two files whose paths differ only in letter case, a file that is also another file's directory in any letter case, an existing file or directory of the wrong kind under `"overwrite"`, and a directory to copy and a destination that contain each other under `"replace"` all throw before anything is deleted.
  - `runSteps()`: `{ type: "install", packageManager }` installs with the given package manager. A failed step's error carries the child's `exitCode`.
  - `packageManagerFromUserAgent()` is exported.
  
  **Behavior change:** the `template` option is now `copy`, and its files are copied as they are. The `{{key}}` placeholders, the `context` and `render` options, and `interpolate()` are removed: write the files that change from code with `write`, and render a prose file with a template engine of your choice.
  
  **Behavior change:** the `install` and `command` steps send their children's standard output to standard error, so it never mixes with a CLI's own output such as `--json` results.
  
  **Behavior change:** `detectPackageManager()` returns `undefined` when no lockfile or user agent names a package manager, instead of `"npm"`.
  
  **Behavior change:** `scaffold()` returns its files sorted, and rejects an empty `dest` and a `dest` that exists and is not a directory, in a dry run as well.

- [#729](https://github.com/chenxin-yan/crust/pull/729) [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--json` handles more of what a command returns or fails with.
  
  - An object property holding `undefined` is left out, as `JSON.stringify` leaves it out, instead of failing with "the command result is not JSON data". An optional field such as `z.string().optional()` no longer breaks `--json` depending on the data. MCP tool results and `nextSteps` json values follow the same rule, through `parseJsonValue()` in `@crustjs/utils/json`.
  - A value that is not JSON data is reported with where it sits: `--json: the command result is not JSON data (items[3].createdAt: Not a plain object).`
  - An argv syntax error, such as an unknown flag or a flag missing its value, is written to stderr as JSON when `--json` is its own word before any `--`, with Core's `details` (the flag's name and the reason). It printed Core's `Error:` line before. The exit code stays 2.
  - The `help` command of `help({ command: true })`, `completion <shell>`, and `@crustjs/mcp`'s `mcp config` return the text they print, so `--json` prints it once as a JSON string, where stdout used to be empty.

- [#713](https://github.com/chenxin-yan/crust/pull/713) [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/prompts` adds two helpers:
  
  - `editor({ initial, filename }, io?)` opens `$VISUAL`, else `$EDITOR`, on a temporary file holding `initial`, resolves with the file's text when the editor exits, and removes the file. `filename` must be a file name, not a path. It rejects with `NonInteractiveError` where no prompt can ask, rejects when no editor is set or the editor fails, and stops the editor when the invocation is cancelled.
  - `openUrl(url)` opens an `http` or `https` URL with the system launcher, the URL passed as one argument without a shell, and resolves `false` instead of throwing when the URL is refused or no launcher starts. `@crustjs/auth`'s `openBrowser()` now applies its `https`-only rule on top of the same launcher, which lives in `@crustjs/utils/process`.

- [#676](https://github.com/chenxin-yan/crust/pull/676) [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/terminal` exports `isCI(env = process.env)`, the rule `confirmation()` and `updateNotifier()` use: `CI` counts as set unless it is unset, empty, `0`, or `false` in any letter case. `@crustjs/extensions` now imports it instead of keeping its own copy; behavior is unchanged.

- [#762](https://github.com/chenxin-yan/crust/pull/762) [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/url` exports `isUrl(value)`, the `URL` check core, `@crustjs/extensions` and `@crustjs/openapi` share: whether `value` is a `URL` of this realm. Behavior of the packages that use it is unchanged.

- [#749](https://github.com/chenxin-yan/crust/pull/749) [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/json`: `isJsonObject()` also accepts `undefined` (and returns `false`), so a field that may be missing can be passed as read. New `isStringArray(value)` narrows a value to an array that holds only strings.

- [#748](https://github.com/chenxin-yan/crust/pull/748) [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `parseJsonText(text)` from `@crustjs/utils/json` parses JSON text and returns it typed as `JsonValue`. It does exactly what `JSON.parse` does, with no reviver, no copy and no validation, so code that reads a few fields from a file or a response can narrow them without an assertion.

- [#720](https://github.com/chenxin-yan/crust/pull/720) [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `readStdin(signal)` is removed from `@crustjs/utils/process`. `@crustjs/utils/terminal` exports `readInput(input, signal)`, which yields a readable stream's chunks until it ends, stops at `signal`'s abort, pauses the stream between chunks, and throws while another reader consumes it. Core's action `stdin` reads through it.

- [#688](https://github.com/chenxin-yan/crust/pull/688) [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/search` exports `createSearchIndex(entries, itemOf)`, the word ranking behind `search()` in `@crustjs/extensions` and `search_tools` in `@crustjs/mcp`. It indexes the caller's own entries, each searched by the item `itemOf` returns for it, which gives its texts in three weight classes (`names`, `descriptions`, `details`); the returned `SearchIndex<T>` takes a query and a limit and returns the best-matching entries themselves, best first, ties in entry order, and none for a limit below 1. A word counts more the fewer items it matches, and a match counts more in a short field than in a long one. `commandSearchItem(path, command)` builds the item of a command from its path, name, aliases, description, arguments, and the flags no Extension declares.

### Patch Changes

- [#765](https://github.com/chenxin-yan/crust/pull/765) [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each `execute()` and `run()` call does less work, which shows most in a process that runs many commands, such as an MCP server or a test suite. What a command prints and returns is unchanged.
  
  - An invocation builds its Extension context only when a hook, a flag handler, or the renderer reads it, and no longer waits a turn for each Extension that has no hook in a phase. Hooks run in the same order; work an application queues on its own with `queueMicrotask()` or an unawaited promise can run later relative to them than it did.
  - The action's `stdout` and `stderr` take `write`, `isTTY`, and `columns` from a shared prototype instead of defining all three on every stream. They read the same and are still read-only; `Object.hasOwn(stdout, "write")` is now `false`.
  - A prepared command's flag definitions are listed once instead of on every parse, and a command with no argument or flag schema skips input validation. An `.output()` schema is validated as before.
  - On Linux, checking whether `SIGHUP`, `SIGINT`, `SIGQUIT`, or `SIGTERM` is inherited as ignored no longer loads `node:os`, which cost Bun at every start.

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

## 0.3.1

### Patch Changes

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

- [#664](https://github.com/chenxin-yan/crust/pull/664) [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Store mutations no longer lose data to other versions, other store instances, or other processes.
  
  - `write()`, `update()`, `patch()`, and `reset()` on the same file now run one at a time in call order, even across store instances in one process, so overlapping `update()` calls no longer drop each other's changes.
  - Each mutation holds an advisory `<name>.json.lock` file, so parallel invocations of your CLI (`cli add & cli add`) keep every update. A lock left by a process that exited is taken over right away, and any lock older than 10 seconds is taken over then. After a crash leaves a lock behind, two processes that start writing at the same instant can both take it, and one of their updates can be lost; the file is never corrupt. A mutation that runs longer than 10 seconds can lose its lock the same way.
  - Writes flush the temporary file to disk before renaming it into place, and on Windows retry a rename that another program's open handle briefly blocks.
  - On Unix, a write keeps the replaced file's owner and, unless `access` sets file bits, its mode, so a user's `chmod 600` no longer resets to the umask default on the next write.
  - `configDir()`, `dataDir()`, `stateDir()`, and `cacheDir()` throw `PATH` instead of returning a relative path when `HOME` (`USERPROFILE` on Windows) is relative or empty, and ignore a relative `APPDATA` or `LOCALAPPDATA` the way they already ignore a relative `XDG_*` value.
  - A schema field with an optional property, such as `z.object({ due: z.string().optional() })`, is accepted under `exactOptionalPropertyTypes` instead of failing with `FIX_JSON_OUTPUT`, and that error now describes what JSON data is.
  - Error messages and temporary files say "store file" and use the store's name (`.notes-<uuid>.tmp`) instead of "config" for every store.
  
  **Behavior change:** `pruneUnknown` now defaults to `false`. `read()` still returns only the declared fields, but `write()`, `update()`, and `patch()` keep keys the store does not declare in the file, so an older version of your CLI no longer deletes fields a newer version wrote. Pass `pruneUnknown: true` to drop unknown keys on the next mutation, as before. With either setting, `read()` no longer returns undeclared keys.
  
  **Behavior change:** a field `validate` or schema that awaits a mutation of the same store file now never settles, because it waits behind the mutation that called it.

- [#655](https://github.com/chenxin-yan/crust/pull/655) [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts, spinners, progress indicators, and `runSteps()` now honor cancellation, and spinner frames no longer stick to log lines.
  
  - Inside a Crust command they follow the invocation's `signal` without passing it. `TerminalIO` (and `withTerminalIO()`) gains a `signal`, so `input({ message }, { signal })` also works. Spinners and progress indicators take a `signal` option, and so does `runSteps()`.
  - **Behavior change:** a `SIGTERM`, a Ctrl-C delivered as a signal, or an aborted `execute({ signal })` cancels a waiting prompt. The prompt shows the cursor again, turns raw mode off, and rejects with `signal.reason`. It no longer hangs, and the terminal is no longer left raw with the cursor hidden.
  - **Behavior change:** `runSteps()` sends `SIGTERM` to the running step's child on abort. Once it exits, it rejects with `signal.reason` and skips the remaining steps. A child still running 5 seconds later gets `SIGKILL`, so a step that ignores `SIGTERM` cannot hang the command. On Windows the child's whole process tree ends at once. Ctrl-C and `SIGTERM` no longer finish the step and exit `0`, and no longer print `exited with code null`.
  - **Behavior change:** inside a Crust command, a spinner or progress indicator's default `sigint: "exit"` handler leaves Ctrl-C to Crust. When the signal aborts, the indicator stops with `✗` and its current message, unless your own `stop()` in the same turn renders its final line, such as `bar.stop("error", "Cancelled")` in a `finally`. The frame no longer freezes, and your final line is no longer dropped. Under any other `SIGINT` listener the indicator stops the same way a turn after the signal and leaves ending the process to that listener. A `SIGINT` the process inherited as ignored stays ignored.
  - An action's default `stdout()`/`stderr()` line now erases a live spinner or progress frame first and redraws it below the line. Lines like `⠙ Running build (0/5)pkg-a: built` no longer appear.
  - `updateNotifier()` stops its registry check as soon as Ctrl-C or `SIGTERM` cancels the run, instead of waiting up to `timeoutMs`.

## 0.3.0

### Minor Changes

- [#510](https://github.com/chenxin-yan/crust/pull/510) [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `tryCoerceNumber` returns `undefined` for empty or whitespace-only input instead of `0`. Store `type: "number"` fields reject a persisted blank string with a `VALIDATION` error instead of reading it as `0`, and `@crustjs/env` reports `PORT=""` as invalid for `type: "number"`, as documented.

- [#602](https://github.com/chenxin-yan/crust/pull/602) [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands can declare their result with `.output(schema)` (any Standard Schema). Declared before `.action()`, TypeScript requires the action to return the schema's input type; at runtime Crust validates the awaited result and returns the schema's output as the `result`, typed in `run()` and passed to `postRun`. A rejected result fails with the new `OUTPUT` `CrustError` code (`details.issues`, paths relative to the result). `CommandSnapshot.outputSchema` carries the result's draft 2020-12 JSON Schema when the schema implements Standard JSON Schema, and `@crustjs/core/tooling` exports `standardJsonSchema(schema, "input" | "output")`, which returns that JSON Schema or `undefined` when the schema has no converter or it throws. Commands without `.output()` are unchanged. `@crustjs/utils/schema` exports the `StandardJSONSchema` and `InferInput` types.

- [#595](https://github.com/chenxin-yan/crust/pull/595) [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/core/tooling` exports the command <-> JSON input mapping that `@crustjs/mcp` used internally. `commandInputSchema(command, path)` describes a command's input as one flat JSON Schema object (each arg and flag by name, plus `raw` for passthrough values), and `parseCommandInput(command, values)` turns such an object into structured `run()` input, converting `url` strings to `URL`s (an invalid one fails with the same `PARSE` error as argv, `Invalid URL for --name.`). Also exported: `commandInputFields(command)` (the arg and `url` field names that split uses), `RAW_INPUT_PROPERTY`, and the `CommandInputFields`, `CommandInputSchema`, `CommandInputPropertySchema`, `RunInputPayload`, and `RunInputValue` types. `@crustjs/utils/json` exports `parseJsonValue(value)`, which returns a detached copy of plain JSON data (reading each property once) and throws a `TypeError` for anything JSON would not round-trip, such as `undefined`, `NaN`, class instances, array holes, or cycles (`-0` is the one exception: it is kept, though `JSON.stringify` writes it as `0`); core uses it for this input and `@crustjs/mcp` for tool results.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop Deno support. Crust now targets Bun and Node.js only.
  
  - `@crustjs/crust`: `crust.runtime: "deno"` and Deno targets are removed; `deno.json`/`deno.jsonc` no longer selects a runtime. `--minify` now defaults to `true` in `--help`.
  - `create-crust`: `--runtime deno` is no longer accepted.
  - `@crustjs/utils`: `PACKAGED_BUILD_KEY` and `isPackagedBuild` are removed from `@crustjs/utils/artifacts`, and Deno compiled executables are no longer detected.
  - `@crustjs/core`: the snapshot protocol no longer checks the packaged-build marker.
  - `@crustjs/mcp`: Deno standalone builds are no longer detected as compiled executables.

- [#540](https://github.com/chenxin-yan/crust/pull/540) [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Bun on Linux, a CLI started with a signal ignored (SIGHUP under `nohup`, SIGINT for a background job in a script) now keeps ignoring it. Core's Ctrl-C handling, timed `runProcess()` calls, and `crust build`'s snapshot step no longer listen for an ignored signal; listening replaced the ignore, and Bun restores the default action when the listener is removed, so the process could die from a signal it was started to ignore. Node already resets inherited ignores at startup, so nothing changes there. macOS on Bun still loses the ignore until Bun keeps the previous disposition (oven-sh/bun#47574). Adds `isSignalIgnored()` from `@crustjs/utils/signals`.

- [#532](https://github.com/chenxin-yan/crust/pull/532) [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `packageManagerFromUserAgent` and `PackageManager` moved from `@crustjs/utils/process` to the new `@crustjs/utils/package-manager`, which does not load `child_process`, so `updateNotifier()` no longer pays for it at startup.

- [#601](https://github.com/chenxin-yan/crust/pull/601) [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/process` exports `readStdin(signal)`, which reads all of stdin as UTF-8 text without blocking the event loop, so aborting `signal` cancels a read waiting on an open pipe or terminal. It reads stdin that already has an encoding or was paused, and returns `""` for stdin an earlier consumer already read to the end instead of waiting for an `end` event that cannot fire again.

- [#608](https://github.com/chenxin-yan/crust/pull/608) [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/utils/process` exports `shellQuote(token)`, which returns a string as one POSIX shell word: unchanged when it contains only safe characters, otherwise single-quoted with apostrophes escaped. `@crustjs/mcp` and `@crustjs/extensions` share it to print commands.

### Patch Changes

- [#558](https://github.com/chenxin-yan/crust/pull/558) [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Start faster on Node. Core, Extensions, and utils load Node built-ins with `process.getBuiltinModule()` where they are used instead of static `node:*` imports, which made Node evaluate every lazy export of `node:fs` and `node:util` at startup. `node:stream`, which is expensive to load on Bun, now loads only for `run()` and for `execute()` with injected `io`.

- [#517](https://github.com/chenxin-yan/crust/pull/517) [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createMcpServer()` and `toolsFromSnapshot()` now throw when an `exclude` path is not a canonical command path, listing each unknown path, so a bad `mcpExtension({ exclude })` path fails when the `mcp` server starts. Previously a misspelled path or an alias was silently ignored and the command stayed exposed as an MCP tool.
  
  `mcp config` now detects a Node single executable application as a compiled executable and prints `<executable> mcp` instead of passing the executable path back to itself as an entry.
  
  `@crustjs/mcp` loads the MCP SDK only when the server starts, so importing the package (and every command of a CLI using `mcpExtension`) no longer pays the SDK's load time.

- [#592](https://github.com/chenxin-yan/crust/pull/592) [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Spinners and progress indicators without a `sink` or ambient terminal output now write standard error through the same writer as `@crustjs/core`'s default `stderr`, so inside a Command Action they stay in order with the action's `stderr()` lines and restore the cursor even when the process exits right away. Their default colors now follow only their own output, so creating a spinner no longer touches `process.stdout`, and `@crustjs/style` no longer reads `process.stdout` when `overrides.isTTY` is given.
  
  **Behavior change:** on macOS and Linux the default output is written synchronously to file descriptor 2, so replacing `process.stderr.write` no longer captures it. Pass a `sink` or use `withTerminalIO()` to capture spinner output.

- [#522](https://github.com/chenxin-yan/crust/pull/522) [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Standard Schema without the optional `types` member now infers its output from the successful `validate()` result (awaited) instead of `unknown` in store fields, env variables, and schema-backed flags and arguments; declared `types.output` still wins. `defineEnv()` now rejects a literal default outside literal `choices` and an async `parse` at compile time, as `defineFlag()` does. A store schema whose output is not JSON data now fails with a `FIX_JSON_OUTPUT` message instead of "not assignable to type 'never'". `@crustjs/effect` exports the `HandlerInput` type that `service()` requires, and `@crustjs/core/tooling` exports `LocalValueBrand`.

- [#518](https://github.com/chenxin-yan/crust/pull/518) [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated skill tables fold line breaks in descriptions into spaces, so a multi-line flag, argument, or command description no longer breaks the markdown table.
  
  An authored `SKILL.md` whose `name` or `description` uses a YAML block scalar (`|`, `>-`) is now rejected with an error asking for a one-line value. Previously the indicator itself (`">-"`) became the skill's description.
  
  The background auto-repair before ordinary commands now repairs only owned links whose target no longer exists. A link to another live installed copy of the CLI (global versus project-local, `npx`) is left alone, so two copies no longer move the link back and forth on every run. `skills repair` and `installSkill()` still re-point such links.
  
  `@crustjs/skills` loads `@crustjs/prompts` and `@crustjs/progress` only when the `skills` command runs. `installSkill()`, `uninstallSkill()`, and `getSkillStatus()` accept readonly `agents` arrays.
  
  Relative skill source paths now resolve from the package that owns a symlinked entrypoint (an npm-linked `node_modules/.bin` script) instead of the consumer's package.

- [#520](https://github.com/chenxin-yan/crust/pull/520) [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On POSIX, `runProcess()` with a `timeout` now also kills the child's process group when the calling process receives `SIGINT`, `SIGTERM`, `SIGHUP`, or `SIGQUIT`, or exits synchronously. The call rejects, and the signal is re-raised when no other listener handles it. Previously the detached child and its descendants outlived an interrupted parent. `crust build` uses this for its compiler `--version` probe, so interrupting a build no longer leaves a stuck probe running.
  
  `@crustjs/utils/process` exports `bindToProcessLifetime()`, the signal and exit policy `runProcess()` and `crust build`'s entry preparation now share.

## 0.2.2

### Patch Changes

- [#482](https://github.com/chenxin-yan/crust/pull/482) [`eca2876`](https://github.com/chenxin-yan/crust/commit/eca287680727e32da4b2770782342969398f7f09) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Skip the skills pre-run link repair when a CLI runs from source (`bun run`, `node`, `deno run`). Previously any source command, even `--version`, repointed every owned skill link, including global ones, to the checkout's `.crust/root/skills`, taking them from the installed CLI until its next run moved them back. An installed CLI (a Crust-built bundle or compiled executable) still repairs stale or dangling links before commands, and `skills install` and `skills repair` still work from source. `@crustjs/utils/artifacts` exports `isSourceRun()`, which reports that mode.

## 0.2.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.

## 0.2.0

### Minor Changes

- [#456](https://github.com/chenxin-yan/crust/pull/456) [`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `crust build` and `build()` now require an explicit artifact kind, set with `"crust": { "artifact": "package" | "binary" }` in package.json, `--artifact`, or the `artifact` build option (the option overrides the config). The implicit defaults are gone: to keep the previous output, set `"artifact": "binary"` for bun and deno projects and `"artifact": "package"` for node projects; the error names the old default for the inferred runtime. Runtime inference is unchanged. New Bun runtime packages (`"runtime": "bun", "artifact": "package"`) stage one root-only package whose commands are Bun-targeted bundles behind `#!/usr/bin/env bun`, so installed commands run on the consumer's Bun. Runtime packages reject `--target` and `crust.targets`. Binary builds select the compiler once (external `bun` on PATH first, then the embedded Bun; `deno` on PATH), check its reported version against `engines.bun`/`engines.deno` before replacing `.crust/` (a `--version` probe that does not exit within 30 seconds is killed and fails the build), print it as `Compiler:`, and record it as `embeddedRuntimeVersion` in `manifest.json`, which now also records `runtime` and `artifact`. Crust never installs or upgrades a compiler. create-crust templates set `crust.artifact` to keep each runtime's existing output.

- [#457](https://github.com/chenxin-yan/crust/pull/457) [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add experimental Deno runtime packages. With `"crust": { "runtime": "deno", "artifact": "package" }` (or `--artifact package`), `crust build` bundles each command with native `deno bundle`, which Deno marks experimental, into a root-only npm package whose `bin/<command>.js` files run on the consumer's installed Deno through `deno run npm:<package>/<command>` or `deno install -g`. The package embeds no runtime, carries no shebang or permission flags, and leaves every grant to the consumer. Building needs `deno` 2.5.0 or newer on PATH, checked in the project directory before `.crust/` is replaced; the bundler version is printed as `Compiler:` but not recorded as `embeddedRuntimeVersion`, and `engines.deno` stays a consumer requirement. `--minify`, `--env-file`, `crust.bunPlugins`, `--target`, and `crust.targets` are rejected for this mode. Deno binaries and their permissions are unchanged.
  
  Finished Deno packages mark themselves through a marker prepended to the bundle, preserving `import.meta.main` for the declared command, so `@crustjs/core` skips Command Snapshot and build-hook execution and `resolveArtifactDir()` from `@crustjs/utils/artifacts` resolves assets beside the installed package, without reading any environment variable. The package must be built against this `@crustjs/core` release or newer: with an older core, the finished package needs `--allow-env` and obeys build-only snapshot variables.

### Patch Changes

- [#458](https://github.com/chenxin-yan/crust/pull/458) [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node standalone binaries: `"runtime": "node", "artifact": "binary"` (or `--artifact binary` for a node project) now builds one Node.js single executable per command and platform with tsdown's executable builder, behind the usual Node launcher and platform packages. `@crustjs/crust` now optionally depends on `tsdown` and `@tsdown/exe`, which the installed crust runs with the external `node` on PATH; no global tsdown is needed. Package managers skip them, rather than failing an engine-strict install, under a Node outside tsdown's engines or with optional dependencies disabled; every other build still works, and Node binary builds then report the missing backend, or a reachable tsdown other than the version crust pins (such as the project's own), before replacing `.crust/` (reinstall with optional dependencies under a compatible Node). That node is the embedded runtime for every target: it must satisfy `engines.node` and the installed tsdown's own requirements (its package engines and executable minimum, Node 26+ with tsdown 0.23), checked before `.crust/` is replaced. Crust never installs or upgrades it. Targets use Node's release names (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win-x64`, `win-arm64`; no musl); every target's official Node.js archive of the same version is downloaded, verified, unpacked, and cached before `.crust/` is replaced, so a missing `tar` (GNU tar also needs `xz` for Linux targets) or `unzip` (Windows targets on other hosts) keeps the previous build, and macOS executables are only signed when built on macOS. Bun first bundles each command for Node exactly like a Node runtime package (so main-module guards, CommonJS entries, and env-file `PUBLIC_*` values behave as in every other build), which makes Bun required for Node binary builds even with `--no-validate`, checked before `.crust/` is replaced; application dependencies are bundled and any other leftover import fails the build; `crust.bunPlugins` is rejected for Node binaries. Staged Node binary packages omit `engines.node`, except on a root that publishes library `exports`. `resolveArtifactDir()` now resolves next to the executable inside a Node single executable application.

- [#457](https://github.com/chenxin-yan/crust/pull/457) [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clean up timed-out subprocess trees instead of only their direct child. POSIX cleanup reaches descendants in the process group; Windows cleanup targets live process trees.
  
  Preserve direct-child termination when POSIX process-group signaling fails, including under Deno with executable-scoped run permission. Full group cleanup requires unrestricted `--allow-run`; denied cleanup is still reported after terminating the child.

## 0.1.0

### Minor Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Publish `@crustjs/utils` as an internal runtime dependency with per-module subpath exports (`@crustjs/utils/<module>`). This is a fresh package that supersedes the unrelated 0.0.x releases.
