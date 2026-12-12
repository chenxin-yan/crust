# @crustjs/skills

## 0.8.1

### Patch Changes

- [#903](https://github.com/chenxin-yan/crust/pull/903) [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let bundlers drop unused Extension and Context factories. Built CLIs skip definition checks already made at build time and freezing of internal prepared nodes, while still copying the caller's argument and flag definitions.

- [#904](https://github.com/chenxin-yan/crust/pull/904) [`99c2286`](https://github.com/chenxin-yan/crust/commit/99c2286f72fdb5d8b44c45d1b6e8cb419cf46eb2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Defer work in built-in Extensions:
  
  - Skip unnecessary setup in `json()` and `noColor()`, and check `updateNotifier()` suppression before reading `rootCommand`.
  - Lazily import `completerAt` inside `__complete` in `@crustjs/completion`.
  - Load the `@crustjs/skills` subcommand handlers and repair logic on demand. Ordinary commands skip repair when the packaged skills directory is missing.
- Updated dependencies [[`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357), [`7b2f4f4`](https://github.com/chenxin-yan/crust/commit/7b2f4f466af97401c0bc89744635e456d348b15f), [`86ef5b8`](https://github.com/chenxin-yan/crust/commit/86ef5b839023bb9d2116bef50eddfc8856525bb4), [`0e2dd7f`](https://github.com/chenxin-yan/crust/commit/0e2dd7f7825e7836c1503d59c985ed17078bbc91)]:
  - @crustjs/utils@0.5.1
  - @crustjs/style@0.6.1

## 0.8.0

### Minor Changes

- [#786](https://github.com/chenxin-yan/crust/pull/786) [`317a40a`](https://github.com/chenxin-yan/crust/commit/317a40ae1d73ca77cc56204119e1480260ba5c75) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ApiResponseError` has the `code` `API_RESPONSE`, and the skills errors have `SKILL_CONFLICT`, `SKILL_SOURCE_CONFLICT` and `SKILL_SOURCE_UNAVAILABLE`, so `--json` and MCP print a code an agent can branch on. The new own property also appears when such an error is spread or passed to `JSON.stringify()`.

- [#870](https://github.com/chenxin-yan/crust/pull/870) [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `AgentClass` type is no longer exported; no function took or returned it.

- [#814](https://github.com/chenxin-yan/crust/pull/814) [`51629b9`](https://github.com/chenxin-yan/crust/commit/51629b96f2c6a6206e4663161b3049129e4af4c3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** bare `my-cli skills` no longer installs. It was shorthand for `skills install`, so a run without a terminal, where prompts answer with their defaults, wrote links into agent directories. It now behaves as any command group: with `help()` registered it prints its help, and otherwise it fails with `Missing command. Available: install, uninstall, repair` and exit code `2`. Run `my-cli skills install`, which takes the same flags (`--scope`, `--all`, `--agent`, `--skill`); the group itself takes none, and `app.run(["skills"], { flags })` no longer type-checks. The `Agent skills` help section names `skills install` when the packaged skills are missing or unreadable.

- [#813](https://github.com/chenxin-yan/crust/pull/813) [`2096f1d`](https://github.com/chenxin-yan/crust/commit/2096f1d48aaf86d14ce4b9cd507653258966e974) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `skillFiles(options?)` builds skills without managing their links: `crust build` writes the generated skill and authored `extras` under `skills/`, as `skills()` does, and the CLI gets no `skills` command, no link repair before commands, and no `Agent skills` help section. Use it when a package manager owns the links into agent directories. It takes the `extras`, `name`, `description`, and `generated` options (new type `SkillFilesOptions`) and shares the id of `skills()`, so `only: [skillFiles]` targets the skills renderer. A Crust-built CLI that registers it carries none of the package's code: no command, link repair, renderer, or agent catalogue. Relative `extras` paths of both `skills()` and `skillFiles()` now resolve against the working directory when the Extension is created, not when its build hook runs.

### Patch Changes

- [#886](https://github.com/chenxin-yan/crust/pull/886) [`833cb22`](https://github.com/chenxin-yan/crust/commit/833cb22c6c93fd5b5235c5b826ec23af71fbbafb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build`, `writeSkills()` and `installSkill()` stop with an error naming a path they check for links but cannot follow, although the filesystem finds it, such as an extended UNC path (`\\?\UNC\server\share\…`) on Windows. Spell such a path as `\\server\share\…` instead.

- [#817](https://github.com/chenxin-yan/crust/pull/817) [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A CLI that imports `editor()`, `writeManPage()` or `writeSkills()` no longer loads `node:fs/promises`, `node:os` or `node:path` at start-up; the function loads them when it runs.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated skill files keep a command, command alias, argument or flag name that contains backticks inside its code span, and so does the `--llms` index for the command usages, arguments and flags it lists: the span is fenced with more backticks than the name holds, so `` a`b `` reads as one name instead of breaking the Markdown. `@crustjs/utils/markdown` exports the helper, `markdownCodeSpan()`, and `markdownFlagSpellings()`, which writes a documented flag's spellings as code spans.

- [#877](https://github.com/chenxin-yan/crust/pull/877) [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A documentation section takes `literal: true` when its body is preformatted lines, such as commands to copy. Help prints it line by line as every section; a man page shows it as a literal display (`.Bd -literal -offset indent`), and generated skills and `--llms` as a fenced code block whose fence is longer than any run of backticks in the body, so no renderer reflows the lines or reads `# …` as a heading. A merged section is literal when any part is. `completion()`'s `Setup` section is literal and no longer limited to help, so man pages, skills and `--llms` show the line to add for each shell too. `@crustjs/utils/markdown` exports `markdownCodeBlock()`. A man page also reads a CRLF line ending in a body as one line break, where the CR used to become a space at the end of the line.

- [#798](https://github.com/chenxin-yan/crust/pull/798) [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A generated skill file escapes a `|` in an argument name, which ended the name's cell in the Arguments table and shifted the rest of the row.

- [#786](https://github.com/chenxin-yan/crust/pull/786) [`317a40a`](https://github.com/chenxin-yan/crust/commit/317a40ae1d73ca77cc56204119e1480260ba5c75) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A generated command file now lists the command's aliases and its own deprecation under its heading, as the skill's instructions say the file does.

- [#857](https://github.com/chenxin-yan/crust/pull/857) [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A forced `installSkill()`, or an overwrite approved in `skills install`, no longer deletes or unlinks the skill's own source, or part of it, when an agent folder overlaps that source, such as OpenClaw's project folder `skills/<name>`, or holds a symlink the source path resolves through. Installation now throws instead of replacing it.

- [#781](https://github.com/chenxin-yan/crust/pull/781) [`65a32ba`](https://github.com/chenxin-yan/crust/commit/65a32bac3af9f82e6c5e391080b7ed7b6d3bac7f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Commands other than `skills` start faster: Node built-ins load only when used, and the check before each command reads no `SKILL.md` unless a shared link is broken. A packaged `SKILL.md` that cannot be read is now reported only when a link needs repair, or by the `skills` command.

- [#802](https://github.com/chenxin-yan/crust/pull/802) [`10f11fa`](https://github.com/chenxin-yan/crust/commit/10f11faeb0066546b190289bdef97b32891c350c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Man pages and other files `crust build` writes no longer contain the build's temporary directory in the `Agent skills` section: they list each skill by name and description, and two builds produce the same man page. `--help` of the installed CLI still shows where its skills are.

- [#857](https://github.com/chenxin-yan/crust/pull/857) [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `writeSkills()` no longer deletes the working directory or an `extras` directory when a symlink anywhere in either path makes them overlap, or when replacing `outDir` would remove a symlink an `extras` path resolves through; it rejects that `outDir` as it already did for the same path spelled directly, with a message that now says the two directories overlap instead of that the `extras` directory is inside `outDir`. An `outDir` inside an `extras` directory is now rejected too, since the build read its previous output as authored files.

- [#868](https://github.com/chenxin-yan/crust/pull/868) [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Warnings written to stderr are coloured for stderr, not for stdout: a redirected stderr no longer gets escape codes just because stdout is a terminal.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`0dd84f0`](https://github.com/chenxin-yan/crust/commit/0dd84f0c9e5a6e7e9092aaa8d6862ea249528255), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`373a8b9`](https://github.com/chenxin-yan/crust/commit/373a8b9c713ca7e39962e9f890b74b6ecfe544fa), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/core@0.8.0
  - @crustjs/prompts@0.5.0
  - @crustjs/progress@0.4.0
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

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `artifactPath(path)` replaces `resolveArtifactDir(name)` and accepts a path below a shipped directory, so files shipped with your CLI no longer need a `join`.
  
  ```ts
  import { artifactPath } from "@crustjs/core";
  
  const template = artifactPath("templates/base");
  const schema = readFileSync(artifactPath("data/schema.json"), "utf8");
  ```
  
  The path starts with an Extension artifact or `crust.include` directory name. An absolute path, an empty, `.`, or `..` segment, or a segment starting with a drive such as `D:` throws.
  
  `loadPackagedSkills()` reads the skills shipped with the CLI when called without a directory.
  
  **Behavior change:** `resolveArtifactDir()` is removed from `@crustjs/core`. Rename each call to `artifactPath()`; a single directory name works as before.

- [#754](https://github.com/chenxin-yan/crust/pull/754) [`f8a4e14`](https://github.com/chenxin-yan/crust/commit/f8a4e1456f9bd1c6868f8c7878162217774934c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking (types):** `completion()` and `skills()` called with a `command` typed as `string` return an `Extension` whose contributed commands are `ReadonlyArray<AnyCommandDefinition>` instead of `ReadonlyArray<CommandDefinition<any, any, any, any>>`. Their elements have a `string` name and no `.as()`. The command tree stays open as before, and a literal `command` name, or none, is unaffected.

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

- [#728](https://github.com/chenxin-yan/crust/pull/728) [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Man pages and skills use the new command metadata. Man pages gain an `EXAMPLES` section, list `.group()` commands and flags under `.Ss` subsections, show a flag's `valueName` as its `Ar` argument, and end a repeatable flag with `...`. Skill command files list `examples` under `## Examples` after the usage and show a flag's `valueName` with its last spelling.

- [#772](https://github.com/chenxin-yan/crust/pull/772) [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Behavior change:** the `skills` command no longer answers to `skill`. Run `my-cli skills`; to keep the old name, pass `skills({ command: "skill" })`. `SkillCommandDefinition` takes one type argument, the command name.

- [#733](https://github.com/chenxin-yan/crust/pull/733) [`8b35a10`](https://github.com/chenxin-yan/crust/commit/8b35a101a4ed2b0e1dd66a73697eb175226cac88) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `skill()` Extension is renamed `skills()`, one lower-case factory named for the feature, as `mcp()` and `man()`. Replace `.extend(skill({}))` with `.extend(skills({}))` and `only: [skill]` with `only: [skills]`. The command is still `skills`.

- [#746](https://github.com/chenxin-yan/crust/pull/746) [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - During `crust build`, the `Agent skills` section lists the skills the build hook is about to write, from the options and the authored `SKILL.md` files, instead of reading the build output. Man pages list the packaged skills whatever the `.extend()` order of `skills()` and `man()`.

- [#678](https://github.com/chenxin-yan/crust/pull/678) [`6748e68`](https://github.com/chenxin-yan/crust/commit/6748e683e31ccd038227de9fcaa7d092e8d86a7c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A link now counts as linked when it leads to this copy's skill directory through another link, as in the `.claude/skills/<name>` → `.agents/skills/<name>` layout that `npx skills` writes: real paths are compared, so `skills repair` and `skills install` leave such a link as it is.
  
  The agent list is now generated from the registry of the `skills` package (1.8.1): 78 agents instead of 37. Removed: `xum`. Added: `aider-desk`, `antigravity-cli`, `astrbot`, `autohand-code`, `bob`, `codearts-agent`, `codemaker`, `codestudio`, `continue`, `deepagents`, `dexto`, `eve`, `firebender`, `forgecode`, `fx`, `grok`, `hermes-agent`, `iflow-cli`, `inference-sh`, `jazz`, `kimchi`, `lingma`, `loaf`, `mcpjam`, `minimax-code`, `moxby`, `mux`, `neovate`, `ona`, `posit-assistant`, `promptscript`, `qoder-cn`, `reasonix`, `roo`, `rovodev`, `sarvam-code`, `tabnine-cli`, `terramind`, `tinycloud`, `windsurf`, `zcode`, and `zenflow`. Directories follow upstream, so some agents moved: amp, augment, command-code, crush, cursor, devin, droid, gemini-cli, github-copilot, goose, junie, kilo, mistral-vibe, opencode, openclaw, openhands, pochi, qwen-code, replit, and zencoder are no longer Universal because they use their own directory in at least one scope. `AgentTarget` is the generated id union. Agents without a global skills directory (eve, promptscript) are offered only at project scope, and naming one at global scope is an error. The environment variables upstream honors for a global directory are recorded in the generated table (`CLAUDE_CONFIG_DIR`, `XDG_CONFIG_HOME`, `GROK_HOME`, and others): values are trimmed, a blank value is ignored, and a relative value resolves against the working directory; upstream differs only for a padded or blank `XDG_CONFIG_HOME`. Per-platform paths are not carried.
  
  Agents are no longer detected through a `PATH` lookup. An additional agent counts as installed when the folder containing its global skills directory exists, such as `~/.claude` for `~/.claude/skills`; project folders, the home directory itself, and the shared `~/.agents` do not count.
  
  The Extension no longer registers its build hook inside a bundle that `crust build` produces, so a CLI built with Crust no longer ships the skill renderer: a one-command CLI with `skills({})` bundles about 11 KB smaller.
  
  `skills install` (and bare `skills`) accepts `--agent <id>` and `--skill <name>`, both repeatable, and `skills uninstall` accepts `--skill <name>`. There is no Universal choice: the shared folder is always linked. Each flag answers its prompt; whatever is left is still asked. With `--agent`, a directory the skill does not own is skipped with a warning instead of a confirmation. An unknown agent or skill, or `--all` together with `--agent` or `--skill`, is a usage error.
  
  Skills now use one shared link per scope, the layout `npx skills` writes. Only `.agents/skills/<name>` (or `~/.agents/skills/<name>`) points at the packaged skill; an agent with its own skills folder gets a link to that shared link, and an agent that reads `.agents/skills` needs nothing else. `skills install` always links the shared folder, its agent prompt lists only agents that need their own link (and is skipped when there are none), and a shared path the skill does not own means no agent link for that skill. Before each command, only a broken shared link is repaired, silently; nothing is printed for a shared link held by another installed copy or for a conflict at the shared path, which are left to `skills repair`. Agent links point at the shared link, which does not move, so they are not inspected. `skills repair` also re-points owned agent links that do not lead to this copy so that they target the shared link; an existing agent link that points straight at the packaged skill still leads to this copy, so it keeps working and is left as it is. `skills uninstall` removes the shared link and the agent links.
  
  Type changes: `InstallSkillResult` has a `shared` entry (the new `SharedLinkResult`); `SkillConflictDetails.agent` is optional and absent for a conflict at the shared link; `InstallSkillOptions.agents` defaults to the detected agents, since the shared folder is always linked; `InstallSkillOptions.force` also takes a list of paths, which overwrites only conflicts at those paths (an approval in `skills install` now covers only the path it named); `uninstallSkill()` with `agents` removes only those agents' own links and keeps the shared link, which only a call without `agents` removes. `installSkill()` writes nothing when an agent has no directory at the requested scope.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#767](https://github.com/chenxin-yan/crust/pull/767) [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI carries less code it does not use.
  
  - A program that defines no Context is bundled without the code that serves Contexts, about 2 KB gzip. Each Context carries that code with it, so a bundler drops it when nothing calls `defineContext()`. There is nothing to configure. A CLI that uses a Context is about 0.3 KB larger.
  - A Context or Extension defined by another copy of `@crustjs/core`, such as a second installed version, is refused where it is handed to an app, with a `DEFINITION` error of reason `foreign-handle`. Before, it failed inside Core with a `TypeError`.
  - A CLI that uses `man()` no longer carries the page renderer: `crust build` runs it, the built CLI never does. About 2.7 KB gzip.
  - Bundled with esbuild and the build marker defined, a CLI no longer carries the snapshot protocol, about 1.2 KB gzip. Output from `crust build` is unchanged.
  - Core no longer makes a Node runtime package carry Bun's helper for `await using`.
  - Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/prompts@0.4.0
  - @crustjs/core@0.7.0
  - @crustjs/progress@0.3.0
  - @crustjs/style@0.5.0

## 0.6.1

### Patch Changes

- [#658](https://github.com/chenxin-yan/crust/pull/658) [`ea0d1a7`](https://github.com/chenxin-yan/crust/commit/ea0d1a725e0cd2164fb22213d53d0875aef028f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Arguments can take only the tokens after `--`. Set `afterDoubleDash: true` on the last argument (like clap's `Arg::last`) to write a task runner such as `run <task> [packages...] -- <extra...>`: `run build core -- --watch` sets `packages` to `["core"]` and `extra` to `["--watch"]`. The other arguments fill only from tokens before `--`, tokens after it that the argument doesn't take reach `rawArgs`, and a missing required one reports `Missing required argument "<extra>" (pass it after "--")`. Help, man pages, skills, and `--llms` show it as `[-- <extra>...]`. Typed `run()`, `--input`, and MCP take it by name. `nextSteps()` prints it after `--`. Only the last argument can set it, and the argument before it may be variadic; anything else is a TypeScript error and a `DEFINITION` error (`after-double-dash-position`).
  
  Without the option, `--` works as in 0.6.0 and as POSIX specifies: later tokens are never flags, still fill empty arguments in order (`seek -- -5` binds `-5`), and the rest reach `rawArgs`.
  
  Shell completion now follows the same rules: after `--` it offers no flags or subcommands, keeps completing argument slots, and offers an `afterDoubleDash` argument's values only there. As before, zsh completes arguments only for commands without subcommands.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/utils@0.3.1
  - @crustjs/style@0.4.1
  - @crustjs/prompts@0.3.1
  - @crustjs/progress@0.2.1

## 0.6.0

### Minor Changes

- [#519](https://github.com/chenxin-yan/crust/pull/519) [`29d07af`](https://github.com/chenxin-yan/crust/commit/29d07afabce709506fee35261bf035799de33abb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `completion()` and `skill()` no longer switch off type checking of the host's command tree. After `.extend(completion())` or `.extend(skill({}))`, `app.run()` and `runInteractive()` again reject misspelled command paths and flags, and the contributed command itself is typed (`completion`'s `<shell>` choices, the `skills` subcommands, flags, and default `skill` alias). A literal `command` option is kept as the contributed name; a `command` typed as `string`, or one that may be absent, leaves the tree unchecked, as before. A host command that already uses the contributed name is now reported at compile time, like other Extension command collisions.

- [#612](https://github.com/chenxin-yan/crust/pull/612) [`a65353a`](https://github.com/chenxin-yan/crust/commit/a65353adbddfc5d44274d209983fb232645c2aac) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated command files carry agent metadata: a runnable command with an `.output()` JSON Schema documents it in an `Output` section.

- [#590](https://github.com/chenxin-yan/crust/pull/590) [`1aa56e8`](https://github.com/chenxin-yan/crust/commit/1aa56e8ffd1b5b06619662c22a798c7591f6bad6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: refresh the agent registry against each agent's current documentation.
  
  - **Now universal.** Augment, Command Code, Crush, Droid, Goose, Junie, Kilo Code, Mistral Vibe, OpenClaw, OpenHands, Pochi, Qwen Code, and Zencoder read `.agents/skills/` and `~/.agents/skills/`, so the universal link covers them. They no longer get a second link in their own directories, which made these agents load the skill twice.
  - **Renamed.** `windsurf` is now `devin` (Windsurf became Devin Desktop), `mux` is now `xum` (Mux became Xum), and `kimi-cli` is now `kimi-code-cli`. All three are universal.
  - **Removed.** `roo` and `iflow-cli` (both discontinued), `continue` (no longer maintained), `mcpjam` (an MCP testing tool, not a coding agent), and `neovate`.
  - **Detection.** `PATH` detection now looks for `agy` (Antigravity CLI) and `qodercli` (Qoder). It no longer looks for `claude-code`, which is not a real command. Trae CN no longer matches Trae's `trae` command.
  - **API.** `getAdditionalAgents()` and `isUniversalAgent()` are no longer exported.
  
  Links in the old agent-specific directories (for example `~/.factory/skills/`, `~/.kilocode/skills/`, `.augment/skills/`, `~/.codeium/windsurf/skills/`) are no longer managed. Remove them manually if present.

- [#603](https://github.com/chenxin-yan/crust/pull/603) [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatic skill link repair now runs only before a Command Action, never for `--help`, `--version`, or other flags an Extension handles, whatever the `.extend()` order.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#518](https://github.com/chenxin-yan/crust/pull/518) [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated skill tables fold line breaks in descriptions into spaces, so a multi-line flag, argument, or command description no longer breaks the markdown table.
  
  An authored `SKILL.md` whose `name` or `description` uses a YAML block scalar (`|`, `>-`) is now rejected with an error asking for a one-line value. Previously the indicator itself (`">-"`) became the skill's description.
  
  The background auto-repair before ordinary commands now repairs only owned links whose target no longer exists. A link to another live installed copy of the CLI (global versus project-local, `npx`) is left alone, so two copies no longer move the link back and forth on every run. `skills repair` and `installSkill()` still re-point such links.
  
  `@crustjs/skills` loads `@crustjs/prompts` and `@crustjs/progress` only when the `skills` command runs. `installSkill()`, `uninstallSkill()`, and `getSkillStatus()` accept readonly `agents` arrays.
  
  Relative skill source paths now resolve from the package that owns a symlinked entrypoint (an npm-linked `node_modules/.bin` script) instead of the consumer's package.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`1a688e6`](https://github.com/chenxin-yan/crust/commit/1a688e64357a522fbd9add9cd6054b102a517f11), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468), [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d), [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0
  - @crustjs/core@0.6.0
  - @crustjs/progress@0.2.0
  - @crustjs/prompts@0.3.0
  - @crustjs/style@0.4.0

## 0.5.6

No changes in this release.

## 0.5.5

No changes in this release.

## 0.5.4

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated command docs now list flag `env` variables and arg/flag `choices`, using the same `[env: …]`, `[default: …]`, and `[choices: …]` annotations as help and man pages. Defaults previously rendered as ``Default: `x` `` now render as `` `[default: x]` ``.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated `SKILL.md` frontmatter now escapes quotes and backslashes in `metadata.version`, so such versions no longer produce invalid YAML.
- Updated dependencies [[`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444)]:
  - @crustjs/progress@0.1.5
  - @crustjs/style@0.3.6
  - @crustjs/prompts@0.2.6

## 0.5.3

### Patch Changes

- [#482](https://github.com/chenxin-yan/crust/pull/482) [`eca2876`](https://github.com/chenxin-yan/crust/commit/eca287680727e32da4b2770782342969398f7f09) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Skip the skills pre-run link repair when a CLI runs from source (`bun run`, `node`, `deno run`). Previously any source command, even `--version`, repointed every owned skill link, including global ones, to the checkout's `.crust/root/skills`, taking them from the installed CLI until its next run moved them back. An installed CLI (a Crust-built bundle or compiled executable) still repairs stale or dangling links before commands, and `skills install` and `skills repair` still work from source. `@crustjs/utils/artifacts` exports `isSourceRun()`, which reports that mode.
- Updated dependencies [[`eca2876`](https://github.com/chenxin-yan/crust/commit/eca287680727e32da4b2770782342969398f7f09)]:
  - @crustjs/utils@0.2.2

## 0.5.2

No changes in this release.

## 0.5.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/progress@0.1.4
  - @crustjs/prompts@0.2.5
  - @crustjs/style@0.3.5
  - @crustjs/utils@0.2.1

## 0.5.0

### Patch Changes

- [#465](https://github.com/chenxin-yan/crust/pull/465) [`be574f3`](https://github.com/chenxin-yan/crust/commit/be574f3e2a83342c9571669b4433c3d8c7b70de5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject command names that would escape or overwrite generated skill command files before replacing output

- [#465](https://github.com/chenxin-yan/crust/pull/465) [`be574f3`](https://github.com/chenxin-yan/crust/commit/be574f3e2a83342c9571669b4433c3d8c7b70de5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject Unicode-equivalent generated paths and Windows-invalid command file names before replacing existing skill output.
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0
  - @crustjs/prompts@0.2.4
  - @crustjs/utils@0.2.0
  - @crustjs/style@0.3.4
  - @crustjs/progress@0.1.3

## 0.4.1

### Patch Changes

- [#443](https://github.com/chenxin-yan/crust/pull/443) [`f7a6a45`](https://github.com/chenxin-yan/crust/commit/f7a6a454f4dceb4ccdc4fe7cb32664e1294f1c89) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `skills install` (and its bare `skills` shorthand) is now additive only: it links or repairs the selected skills for the selected agents and never removes existing links. Deselecting an agent or skill during an interactive install leaves its installed link untouched; removal happens exclusively through `skills uninstall`.

## 0.4.0

### Patch Changes

- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0

## 0.3.6

### Patch Changes

- [#431](https://github.com/chenxin-yan/crust/pull/431) [`5e60e33`](https://github.com/chenxin-yan/crust/commit/5e60e33ca5ebc2638dd330b297afee7ca8d1a807) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Interactive installation now selects packaged skills once (when several are packaged) and agents once, instead of prompting per skill; unselected skills are left untouched. Add `skills install` (same as the root command) and `skills uninstall`, and rename `skills update` to `skills repair` (breaking: the `update` name is removed).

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
  - @crustjs/progress@0.1.2
  - @crustjs/prompts@0.2.3
  - @crustjs/utils@0.1.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`4350974`](https://github.com/chenxin-yan/crust/commit/4350974af6b81ce9f0db1e3951cdf8b7b0b43b3d)]:
  - @crustjs/style@0.3.3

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

### Patch Changes

- [#391](https://github.com/chenxin-yan/crust/pull/391) [`e821744`](https://github.com/chenxin-yan/crust/commit/e821744985ace2637a0de450b9af6d69b4a0739c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename the default management command to `skills`, retaining `skill` as an alias. Custom command names remain unchanged.

- [#390](https://github.com/chenxin-yan/crust/pull/390) [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve source-linked command artifacts from the real entrypoint package instead of the consumer package. Preserve existing compiled and bundled artifact lookup.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Only classify ENOENT as a missing skill entry or non-resolving link target. Propagate permission and other filesystem failures from installation, status, and uninstallation instead of silently reporting missing states.
- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0
  - @crustjs/prompts@0.2.2
  - @crustjs/style@0.3.2

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.
- Updated dependencies [[`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d)]:
  - @crustjs/progress@0.1.1
  - @crustjs/prompts@0.2.1
  - @crustjs/style@0.3.1

## 0.2.0

### Minor Changes

- [#345](https://github.com/chenxin-yan/crust/pull/345) [`6afef3d`](https://github.com/chenxin-yan/crust/commit/6afef3d3ca04bd941507298d074d1b54a775c54a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Official Extensions require a caret-compatible `@crustjs/core` peer (`^0.2.0` for this release), excluding older incompatible core APIs rather than accepting all 0.x versions.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: skills are built once, shipped under the package's `skills/` directory, and symlinked into agent directories on opt-in. Runtime generation, the `.crust/skills` store, `crust.json` manifests, copy installs, and version-based synchronization are removed.
  
  - **Extension:** migrate `skillPlugin(options)` to `skill(options)` and `SkillPluginOptions` to `SkillOptions`. Required `distDir` points at packaged skills and is read only at runtime. `extras` supplies authored skills; `name`/`description` override generated frontmatter; `generated: false` ships only extras. `version` now comes from root metadata, `customSkills` becomes `extras`, and `installMode`, `instructions`, `license`, `allowedTools`, `compatibility`, and `disableModelInvocation` options are removed. Put command guidance in documentation `sections`; use authored extras for custom frontmatter.
  - **Build:** `writeSkills({ app?, outDir, version?, name?, description?, extras? })` and `writeSkillsFromSnapshot(snapshot, options)` render without installing. `outDir` must be a dedicated directory named `skills` and is replaced on each build. Omit `app` for extras only; empty builds and extras nested in `outDir` fail. Duplicate authored names throw `SkillSourceConflictError`; an authored skill may replace the same-named generated skill. Optional `version` appears only in the generated SKILL.md metadata. The `skill()` build hook renders from the snapshot into `<outdir>/skills`.
  - **Install:** use `installSkill({ sourceDir, agents?, scope?, force? })` instead of `generateSkill`/`installSkillBundle`. Sources must be `skills/<name>` directories with non-empty SKILL.md `name`/`description` and a closed frontmatter fence. Links are relative to the logical package path for project scope and absolute for global scope; unsupported symlink creation fails clearly. Ownership is determined by targets ending in `skills/<name>`; `uninstallSkill()` removes only owned links. `autoUpdate` and `skill update` repair owned dangling/stale links without creating new installations. Automatic repair is silent when the package ships no skills. The management command reconciles selected agents; `--scope` accepts only `project`/`global`, rejecting invalid values during parsing.
  - **Status and exports:** `skillStatus` becomes `getSkillStatus({ name, sourceDir, ... })`, reporting `linked | dangling | conflict | absent`. Install statuses are `installed | repaired | up-to-date` (`repaired` replaces `updated`); per-agent results include effective `scope`. New exports include `loadPackagedSkills`, `resolveSkillSource`, `SkillSourceUnavailableError`, `SkillSourceConflictError`, `WriteSkillsOptions`, `PackagedSkill`, and `SkillLinkStatus`. Migrate `GenerateOptions`/`GenerateResult` and `InstallSkillBundleOptions`/`InstallSkillBundleResult` to `InstallSkillOptions`/`InstallSkillResult`, `StatusOptions`/`StatusResult` to `SkillStatusOptions`/`SkillStatusResult`, and `UninstallOptions`/`UninstallResult` to `UninstallSkillOptions`/`UninstallSkillResult`.
  - **Other removals:** `annotate`, `SkillCommandAnnotations`, `resolveSkillName`, `resolveCanonicalSkillPath`, `SkillMeta`, `SkillKind`, `SkillInstallMode`, `CustomSkillConfig`, `SkillConflictDetails`, `SkillKindMismatch`, and `SkillManifestMalformed` are no longer root exports. Use build options and sections for generated metadata/guidance. `detectInstalledAgents()` takes no arguments.
  - **Agents:** Warp and Zed are new universal targets; Pi now uses `~/.agents/skills` and `.agents/skills`. Antigravity uses `.agents/skills` (project) and `~/.gemini/config/skills` (global); Mistral Vibe uses `$VIBE_HOME/skills`, falling back to `~/.vibe/skills`. Old Pi links at `~/.pi/agent/skills`/`.pi/skills`, Antigravity links at `.agent/skills`/`~/.gemini/antigravity/skills`, and `~/.vibe/skills` links when `VIBE_HOME` points elsewhere are no longer managed; remove them manually.
  - **Generated documentation:** root help/man pages list packaged skills with descriptions and source paths; SKILL.md command tables include descriptions. Application-authored "Agent skills" sections are preserved. A direct subcommand sharing the root name now fails generation rather than overwriting the root documentation file.

### Patch Changes

- [#360](https://github.com/chenxin-yan/crust/pull/360) [`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attribute files returned by Extension build hooks to their Extension ids, transport the Build Report to `crust build`, and print a concise per-hook artifact summary before compilation.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Default `ExtensionFactory` dependency, provider, flag, and command parameters to closed contribution sets. Published factories can now omit empty trailing type arguments; explicitly use the broad upper-bound type for namespaces that must remain open.

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatically validate observable constraints at authoring, preparation, deferred definition consumption, and invocation. Dynamic names and collections use the same APIs; spread collections into variadic builder methods. Consume deferred Extension factory/section results when produced and verify declared Context availability without constructing Contexts.
  
  Keep known invocation contracts strict: literal choices, required fields, supplied positional prefixes, nonempty required variadics, value kinds, and command paths retain compile-time checking. Fresh object literals reject typo keys alongside valid required fields; standard structural assignability still permits extra keys on predeclared objects. Schemas and custom parsers retain raw input contracts independently of their action output types.
  
  A bare `Crust` has an empty argument tuple. Prefer inferred authoring builders; `AnyCrust` is a completed-app inspection/invocation view with broad input and an unknown action result, not authoring authority. Dynamic/open shapes retain independently known fields, and uncertain unions retain conservative obligations. Broad string names work without wrappers; known-invalid union members remain rejected.
  
  Own normalized structural definition arrays without cloning JSON, URL, schema, callback, or Context-option payloads. Preserve Context/Extension defining data through structural copies, lazy setup, once-per-invocation resolution, replacement ordering, preRun/finish ordering, and cleanup. Keep static duplicate checks that protect earlier typed consumers; supported dynamic replacements retain last-write-wins. Supplied removed flag keys fail binding, but omitting a retired defaulted flag can still leave an earlier action observing undefined.
  
  Preserve TypeScript-owned metadata, dependency, and callback-value demands, including conditional/nested providers used by descendant hooks. Recipe-local duplicate Context checks use actual local providers rather than inherited/demanded names, allowing compatible local provisioning while rejecting incompatible values and repeated local providers. Preserve precise static Extension contributions and migrate configurable Completion/Skills callers to ordinary composition.
- Updated dependencies [[`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`38e7298`](https://github.com/chenxin-yan/crust/commit/38e7298954c60ec0a45dcfa830b515b2bc32ece0), [`59b8ec6`](https://github.com/chenxin-yan/crust/commit/59b8ec6ae3eae3da450d3297e375fee057296379), [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996), [`37a4ae1`](https://github.com/chenxin-yan/crust/commit/37a4ae15d7cc635406ad2f7643afaad6d7391e75), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`72b462e`](https://github.com/chenxin-yan/crust/commit/72b462e110c421ce453b7a2f81ef0e284f908607), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95)]:
  - @crustjs/core@0.2.0
  - @crustjs/progress@0.1.0
  - @crustjs/prompts@0.2.0
  - @crustjs/style@0.3.0

## 0.1.2

### Patch Changes

- 42979d9: Make `force: true` rewrite same-version generated skills and bundles in addition to overwriting conflicting install directories.
- Updated dependencies [e298f11]
  - @crustjs/utils@0.0.3
  - @crustjs/core@0.0.19

## 0.1.1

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

- Updated dependencies [0dc69b1]
- Updated dependencies [d08439a]
- Updated dependencies [d08439a]
- Updated dependencies [c4d2b22]
- Updated dependencies [c4d2b22]
  - @crustjs/utils@0.0.2
  - @crustjs/core@0.0.18

## 0.1.0

### Minor Changes

- 2de97e2: `skillPlugin` now accepts a `customSkills` array for managing hand-authored
  skill bundles alongside the auto-generated command-reference skill. Each
  entry runs through the same lifecycle as the main skill (auto-update,
  interactive multiselect, `skill update`) and adds its own multiselect
  prompt after the main one, in array order.

  ```ts
  import { Crust } from "@crustjs/core";
  import { skillPlugin } from "@crustjs/skills";
  import pkg from "./package.json" with { type: "json" };

  new Crust("my-cli")
  	.meta({ description: "My CLI" })
  	.use(
  		skillPlugin({
  			version: pkg.version,
  			customSkills: [
  				{
  					name: "funnel-builder",
  					sourceDir: "skills/funnel-builder",
  					version: pkg.version,
  				},
  			],
  		}),
  	)
  	.run(() => {});
  ```

  `CustomSkillConfig.sourceDir` accepts a `URL` (`file:` protocol), an
  absolute path, or a bare relative string resolved from the nearest
  `package.json` walking up from `process.argv[1]` — the same three modes
  used by `installSkillBundle()`. Each entry's `version` drives
  auto-update detection (compared against the recorded `crust.json`
  version) and is typically wired to the consuming package's
  `package.json` `version`. Per-entry `scope` and `installMode` overrides
  are optional; unset values inherit from the plugin's `defaultScope` /
  `installMode`.

  Setup-time validation enforces:

  - Each `name` satisfies `isValidSkillName`.
  - No `name` collides with the main skill's name.
  - All `name` values are unique within the array.
  - Each `version` is a non-empty string.
  - Each `sourceDir` is a `string` or `URL`.

  Bundle files are copied as raw bytes, so supporting binary assets round-trip
  unchanged. Passing `agents: []` to `installSkillBundle()` validates the
  bundle without installing it.

  Per-entry failures are logged with the bundle name and never abort other
  entries. Failures from explicit `skill --all` and `skill update` set a
  non-zero exit code so automation notices partial failures; startup
  auto-update remains warning-only. When `customSkills` is omitted or empty,
  only the generated main skill is managed.

  The bundle's `SKILL.md` frontmatter `name:` must equal the configured
  `name` — mismatches are rejected at install time so plugin status /
  uninstall paths can never drift from the canonical install location.

- 2de97e2: `CustomSkillConfig.version` is now optional in `skillPlugin`'s
  `customSkills`. When omitted, the entry inherits the plugin's top-level
  `version` — the typical case when the bundle ships in the same package as
  the consuming CLI. Pass an explicit value to opt into independent
  versioning (e.g. a bundle vendored from another package at a different
  release cadence).

  ```ts
  skillPlugin({
    version: pkg.version,
    customSkills: [
      // Inherits `version: pkg.version` from the plugin.
      { name: "funnel-builder", sourceDir: "skills/funnel-builder" },
      // Explicit override for an independently-versioned bundle.
      {
        name: "vendored-toolkit",
        sourceDir: "skills/vendored-toolkit",
        version: "0.3.0",
      },
    ],
  });
  ```

  This aligns `version` with how `scope` and `installMode` already inherit
  from the plugin. The existing required-`version` shape keeps working —
  all current configs are unchanged.

  Setup-time validation now rejects an explicit empty-string `version` so a
  typo can't silently fall through to the plugin-level fallback. Omitting
  the field entirely is the supported way to inherit.

- dac902a: **Add `installSkillBundle()` for hand-authored skill bundles.**

  New `installSkillBundle(options)` entrypoint installs a directory containing
  `SKILL.md` and supporting files through the same canonical-store + agent
  fan-out pipeline used by `generateSkill()`. The bundle's `SKILL.md`
  frontmatter is the source of truth for `name` and `description` — both are
  required, and Crust reads them without rewriting the file. `version` is a
  required option (typically wired to the consuming package's `package.json`
  `version`) recorded in `crust.json` for update detection. Files are copied
  as UTF-8 text (binary supporting files are not supported). Bundle contents
  are copied as authored — there is no implicit name-based filtering of
  `node_modules/`, dotfiles, etc.; bundle authors are responsible for
  pointing `sourceDir` at a clean directory. `crust.json` at the bundle
  root is reserved: if found in the source, the call throws so the conflict
  surfaces immediately. Crust then writes a fresh `crust.json` for
  ownership tracking. Symlinks that escape the bundle root are rejected.

  ```ts
  import { installSkillBundle } from "@crustjs/skills";
  import pkg from "./package.json" with { type: "json" };

  await installSkillBundle({
  	sourceDir: "skills/funnel-builder",
  	agents: ["claude-code"],
  	version: pkg.version,
  });
  ```

  `sourceDir` accepts an absolute path, a `file:` URL, or a relative path
  resolved from the nearest `package.json` walking up from `process.argv[1]`
  (matching `@crustjs/create`'s template resolution).

  **Additive `kind` field on `crust.json`.** Generated and bundle skills now
  record their origin in `crust.json` as `kind: "generated" | "bundle"`.
  Legacy `crust.json` files written before this field existed are read as
  `"generated"` for backward compatibility — existing generated installs
  continue to update cleanly without a migration step.

  **New `kindMismatch` and `manifestMalformed` details on `SkillConflictError`.**
  Attempting to install a bundle on top of a generated skill (or vice versa)
  at the same name now throws `SkillConflictError` with
  `details.kindMismatch: { existing, attempted }`. A directory whose
  `crust.json` exists but is unparseable, missing a version, or declares an
  unrecognized `kind` surfaces as `details.manifestMalformed: { reason,
rawKind? }`. Pass `force: true` to overwrite, or uninstall the existing
  skill first.

  `generateSkill()` behaviour is unchanged for existing callers.

  Resolves part of #110 (the lower-level primitive half; plugin integration
  via `skillPlugin({ customSkills })` is tracked separately).

### Patch Changes

- d4cd621: # Make `agents` optional on `generateSkill`, `uninstallSkill`, and `skillStatus`

  The `agents` field on `GenerateOptions`, `UninstallOptions`, and
  `StatusOptions` is now optional. The default differs by entrypoint so
  install behavior tracks the current machine, while uninstall and status
  sweep every known path:

  | Entrypoint                      | Default when `agents` is omitted                              | `PATH` I/O? |
  | ------------------------------- | ------------------------------------------------------------- | ----------- |
  | `generateSkill`                 | `[...getUniversalAgents(), ...await detectInstalledAgents()]` | Yes         |
  | `uninstallSkill`, `skillStatus` | Every supported agent (exhaustive sweep of all known paths)   | No          |

  In all three, `agents: []` is treated as a no-op (no install, uninstall, or
  status entries). An explicit array always overrides the default.

  **Behavior change.** Existing callers that pass an explicit `agents` array
  keep their current behavior. Callers that omit `agents` (or pass
  `agents: undefined`, which is common from object spread) now trigger the
  defaults above:

  - `generateSkill` performs filesystem I/O via `detectInstalledAgents()` to
    probe `PATH` for installed agent CLIs.
  - `uninstallSkill` and `skillStatus` do not probe `PATH`; they iterate the
    full agent registry and stat each per-agent path, which can return a
    larger result set than before (one entry per supported agent).

  **Migration.**

  ```ts
  // Before — manual composition of universals + detected agents
  const universal = getUniversalAgents();
  const additional = await detectInstalledAgents();
  await generateSkill({
    command,
    meta,
    agents: [...universal, ...additional],
    scope: "global",
  });

  // After — same result, no manual composition
  await generateSkill({ command, meta, scope: "global" });
  ```

  `getUniversalAgents()`, `getAdditionalAgents()`, and
  `detectInstalledAgents()` remain exported for callers who want fine-grained
  control.

  **Bug fix.** `detectInstalledAgents()` no longer reports a command as
  installed when the matching `PATH` entry is an executable directory rather
  than a file. The probe now requires the entry to be a regular file (or
  symlink to one) before checking the `X_OK` bit.

- Updated dependencies [075490b]
- Updated dependencies [b87e0ee]
- Updated dependencies [f1baa45]
- Updated dependencies [075490b]
- Updated dependencies [8779692]
- Updated dependencies [67f815a]
- Updated dependencies [82f5ad6]
- Updated dependencies [9db2613]
- Updated dependencies [3421dbf]
  - @crustjs/style@0.2.0
  - @crustjs/core@0.0.17
  - @crustjs/prompts@0.1.0
  - @crustjs/progress@0.0.4

## 0.0.24

### Patch Changes

- Updated dependencies [df08a3a]
- Updated dependencies [7ca5e5f]
- Updated dependencies [df08a3a]
- Updated dependencies [67a9f25]
  - @crustjs/style@0.1.0
  - @crustjs/prompts@0.0.13
  - @crustjs/progress@0.0.3

## 0.0.23

### Patch Changes

- Updated dependencies [23fae62]
  - @crustjs/prompts@0.0.12

## 0.0.22

### Patch Changes

- 2ea1028: Suppress the universal skills agent hint when the skill command runs non-interactively.

  This keeps `skill` output focused on actual changes and avoids showing the universal agent support list during no-op runs that default to the current installed selection.

- 341f3b1: Add a new `@crustjs/progress` package and move the canonical `spinner()` implementation there.

  `@crustjs/prompts` now temporarily re-exports `spinner` and related types as deprecated compatibility exports, with removal planned for `v0.1.0`.

  Update internal consumers and docs to use `@crustjs/progress` as the new home for spinner-based progress UI.

- Updated dependencies [def425e]
- Updated dependencies [341f3b1]
  - @crustjs/core@0.0.16
  - @crustjs/progress@0.0.2
  - @crustjs/prompts@0.0.11

## 0.0.21

### Patch Changes

- 687b1b8: Fix scope resolution in skill auto-update to properly deduplicate project and global scopes when they resolve to the same effective scope.
- Updated dependencies [9b57c50]
  - @crustjs/style@0.0.6
  - @crustjs/prompts@0.0.10

## 0.0.20

### Patch Changes

- 4634996: Strengthen rendered skill workflow prompts to use stricter dictation tone so agents follow command documentation more consistently.

## 0.0.19

### Patch Changes

- Updated dependencies [5e0afa4]
  - @crustjs/core@0.0.15

## 0.0.18

### Patch Changes

- 5cc32c7: Add `--all` flag to skill command for non-interactive installation to all detected agents
- bff135a: Use raw CLI name as the canonical skill directory name instead of prepending `use-`, and add legacy `use-*` install migration compatibility

## 0.0.17

### Patch Changes

- 954be97: Add custom instructions and command annotations support. Plugin-level `instructions` option renders top-level guidance into SKILL.md, and `annotate()` attaches agent-facing instructions to individual commands. Also forwards `license`, `allowedTools`, `compatibility`, and `disableModelInvocation` from plugin options to skill metadata.
- Updated dependencies [f78b327]
  - @crustjs/core@0.0.14

## 0.0.16

### Patch Changes

- 32449a1: Show supported agents in Universal skill option. When selecting agents for skill installation, the Universal option now displays which agents support the universal skill format (e.g., "Agents supporting universal skills: Amp, Cline, Codex, Cursor, Gemini CLI, GitHub Copilot, Kimi Code CLI, OpenCode, Replit").
- Updated dependencies [944f852]
- Updated dependencies [6dea64c]
- Updated dependencies [819bad7]
  - @crustjs/style@0.0.5
  - @crustjs/core@0.0.13
  - @crustjs/prompts@0.0.9

## 0.0.15

### Patch Changes

- 3a13f2b: Add canonical `.crust/skills` store with configurable symlink/copy install strategy.

  - Skill bundles are now rendered once to a canonical store (`.crust/skills/` for project scope, `~/.crust/skills/` for global scope) and then installed into agent-specific paths via symlink or copy.
  - Add `installMode` option (`"auto"` | `"symlink"` | `"copy"`) to `GenerateOptions` and `SkillPluginOptions`. Default `"auto"` creates symlinks with fallback to copy; `"symlink"` requires symlinks or fails; `"copy"` writes full copies.
  - Add `resolveCanonicalSkillPath()` export for resolving the canonical store path.
  - Uninstall now cleans up the canonical store when no agent install paths remain.
  - Export new `SkillInstallMode` type from package root.

- 42b05c7: Replace spawn-based agent detection with non-executing PATH lookup to prevent unrelated IDE CLIs from launching during normal CLI startup.
  - Replace `checkCommandAvailable`/`runCommand` (which spawned `<cmd> --version`, `<cmd> -v`, `<cmd> version`) with `isCommandOnPath()` — a pure filesystem PATH scan using `fs.accessSync` with `X_OK`. This eliminates the bare `version` positional arg that caused Electron-based IDEs (Antigravity, Kiro) to open on macOS.
  - Remove `detectInstalledAgents()` from `autoUpdateSkills` and `buildSkillUpdateCommand`. Auto-update and `skill update` now check all known agents via `skillStatus()` (filesystem-only), avoiding any PATH probing during normal CLI startup.
  - Keep `detectInstalledAgents()` only for the interactive `skill` command UX, now backed by the safe PATH lookup.

## 0.0.14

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

- 0944e0e: Normalize universal agent messaging in `skill` command output.

  - Auto-update messages now report universal targets as `Universal` instead of enumerating each supported universal agent.
  - Install and overwrite success output now prints a single `Universal -> <path>` entry for universal installs.
  - Remove output now reports `Removed from Universal` (and combines with additional agents when applicable).

- cd33d3f: Strengthen generated skill guidance to reduce CLI command hallucinations.

  - `SKILL.md` now explicitly requires reading the mapped command doc before giving command-specific answers.
  - Generated command docs now include an authority section stating that only documented flags/options/aliases/defaults are supported.
  - Rendering and e2e tests were updated to enforce the stricter verification contract.

- Updated dependencies [b8ebfa4]
  - @crustjs/core@0.0.12

## 0.0.13

### Patch Changes

- ab4b601: fix universal agent path issue

## 0.0.12

### Patch Changes

- a1329a2: Refactor skills agent handling to support a broader agent matrix with a universal install group. Detection now uses CLI command probes for additional agents, universal targets are exposed as a single selectable option, and prompt behavior includes already-installed additional targets even when the agent binary is not detected. Also simplify `crust.json` metadata and align docs with the new install and detection model.

## 0.0.11

### Patch Changes

- c089f62: Generate a single-file command reference by embedding all commands (including nested commands) directly in SKILL.md and removing command-index.md. Also clarify executable routing by documenting that any command labeled `runnable` (including `runnable, group`) can be executed.
- Updated dependencies [9f81bcc]
- Updated dependencies [72ea166]
  - @crustjs/core@0.0.11

## 0.0.10

### Patch Changes

- Updated dependencies [f704195]
  - @crustjs/prompts@0.0.8

## 0.0.9

### Patch Changes

- 96ca6b2: Adopt the new builder-style command API across core and official packages, including inherited flags, lifecycle hooks, plugin usage, and command metadata improvements. Update related tooling, templates, and documentation to align with the new command authoring flow.
- Updated dependencies [96ca6b2]
  - @crustjs/core@0.0.10

## 0.0.8

### Patch Changes

- f7d68ea: Support non-interactive mode for the `skill` command.

  - Detect TTY and conditionally pass `initial` to prompts so the command works in CI/piped environments.
  - In non-interactive mode, install skills to all detected agents automatically.
  - In non-interactive mode, skip conflict overwrite (safe default).

- 8c87b69: Refactor skill plugin: remove `autoInstall`, keep auto-update, polish UI.
  - Remove `autoInstall` option — the plugin now only auto-updates already-installed skills. First-time installation should be done via the interactive `skill` subcommand or programmatically using the exported primitives (`detectInstalledAgents`, `skillStatus`, `generateSkill`).
  - Move auto-update logic from middleware to setup phase, making it independent of plugin registration order.
  - Add scope-aware agent detection: `detectInstalledAgents()` now respects the configured scope (`global` or `project`) with fallback from project to global roots.
  - Accept options object in `detectInstalledAgents()` with backwards-compatible string parameter support.
  - Skip auto-update during build validation mode (`CRUST_INTERNAL_VALIDATE_ONLY`).
  - Use spinner from `@crustjs/prompts` for auto-update messages instead of raw `console.log`.
  - Style interactive command output with `@crustjs/style` (`bold`, `dim`, `yellow`).
  - Replace hardcoded defaults with `DEFAULT_SKILL_COMMAND_NAME` and `DEFAULT_SKILL_SCOPE` constants.
  - Move `@crustjs/prompts` and `@crustjs/style` from peer to direct dependencies.
  - Fix incorrect `skillPlugin()` JSDoc example that placed `plugins` inside `defineCommand()` instead of `runMain()`.

## 0.0.7

### Patch Changes

- Updated dependencies [81608ea]
  - @crustjs/prompts@0.0.7

## 0.0.6

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- Updated dependencies [a1f233e]
- Updated dependencies [b17db37]
- Updated dependencies [e3624b2]
  - @crustjs/core@0.0.9
  - @crustjs/prompts@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies [695854e]
  - @crustjs/prompts@0.0.5

## 0.0.4

### Patch Changes

- 7be331c: Improve `skillPlugin()` auto-install messaging to clearly distinguish first-time installs from updates. Auto-installs now print an explicit notification, and when the interactive command is enabled, the message includes a `my-cli skill` management hint.
- 5c0d1b3: Enable `skillPlugin()` interactive command injection by default. The `skill` subcommand is now registered unless `command: false` is explicitly set, reducing setup friction for skill management. Update `SkillPluginOptions` docs to reflect `command` defaulting to `true` and clarify the opt-out behavior.
- 0221ca7: Rename `manifest.json` to `crust.json` and add conflict detection for non-Crust skill directories. `generateSkill()` now throws `SkillConflictError` when the target directory exists but lacks a `crust.json`, preventing silent overwrites of manually created or third-party skills. The plugin middleware warns and skips, while the interactive `skill` command prompts the user to confirm overwriting. A `force` option is available on `GenerateOptions` for programmatic override.
- 6d8aaf0: Harden SKILL.md generation with bug fixes and new features:

  **Bug fixes:** YAML frontmatter values containing special characters (`:`, `#`, `*`, `!`, etc.) are now properly escaped with double quotes. Markdown table cells in args/flags tables now escape literal `|` characters to prevent broken rendering.

  **New features:** Added `isValidSkillName()` export that validates skill names against the Agent Skills spec pattern (`^[a-z0-9]+(-[a-z0-9]+)*$`, 1–64 chars); `generateSkill()` now throws on invalid names. Added optional `allowedTools`, `license`, `compatibility`, and `disableModelInvocation` fields to `SkillMeta`, emitted conditionally in YAML frontmatter.

  **Improved output:** SKILL.md now includes "when to use this skill" guidance text derived from the skill description, and uses stronger directive language for lazy-loading command files.

## 0.0.3

### Patch Changes

- 1d75efd: Rewrite interactive skill command to single multiselect prompt and add `use-` prefix idempotency guard to `resolveSkillName`

## 0.0.2

### Patch Changes

- 384e2a9: Add `addSubCommand` to plugin `SetupActions`, allowing plugins to inject subcommands during setup. User-defined subcommands take priority over plugin-injected ones. `Command.subCommands` is now always initialized (non-optional).

  Redesign `@crustjs/skills` from a build-time CLI tool into a runtime plugin. `skillPlugin()` handles auto-update of installed skills and optionally registers an interactive `skill` subcommand via `addSubCommand`. Skill metadata (name, description) is derived from the root command — only `version` needs to be supplied. Remove `createSkillCommand` and `SkillCommandOptions` from public API.

- Updated dependencies [384e2a9]
  - @crustjs/core@0.0.8
