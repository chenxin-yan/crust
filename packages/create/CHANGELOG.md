# @crustjs/create

## 0.4.5

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0

## 0.4.4

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.

## 0.4.3

### Patch Changes

- Updated dependencies [[`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/utils@0.6.0

## 0.4.2

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.

## 0.4.1

### Patch Changes

- [#857](https://github.com/chenxin-yan/crust/pull/857) [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` now throws on a `conflict` value other than `"abort"`, `"overwrite"`, or `"replace"`, such as a misspelling or `null` from JavaScript. Such a value used to overwrite existing files.

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` now throws an error naming both files when the copied directory holds a file and its `_` form, such as `.gitignore` and `_gitignore`, instead of silently keeping whichever it read last.

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `open-editor` step clears its 500 ms timer when the editor exits or fails to launch, so a scaffolder no longer stays alive until that timer ends.

- [#857](https://github.com/chenxin-yan/crust/pull/857) [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` with `conflict: "overwrite"` now throws, also in a dry run, when a file it would overwrite is a hard link to another file, a FIFO, or a device. It used to write through a hard link, changing the file under its other name, and could block forever opening a FIFO.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0

## 0.4.0

### Minor Changes

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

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

### Patch Changes

- [#750](https://github.com/chenxin-yan/crust/pull/750) [`35b0a7a`](https://github.com/chenxin-yan/crust/commit/35b0a7aca45333d8c7acf35320c1501db15c5a97) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` rejects a `write` value that is not a string, such as `undefined` or `null` from an untyped caller, before anything is deleted or written. Before, the call failed with a Node TypeError, or silently kept the copied file when one existed at that path. A `Buffer` or `Uint8Array`, whose bytes an untyped caller could write before, is rejected too: put a binary file in the directory given to `copy`.

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0

## 0.3.1

### Patch Changes

- [#655](https://github.com/chenxin-yan/crust/pull/655) [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prompts, spinners, progress indicators, and `runSteps()` now honor cancellation, and spinner frames no longer stick to log lines.
  
  - Inside a Crust command they follow the invocation's `signal` without passing it. `TerminalIO` (and `withTerminalIO()`) gains a `signal`, so `input({ message }, { signal })` also works. Spinners and progress indicators take a `signal` option, and so does `runSteps()`.
  - **Behavior change:** a `SIGTERM`, a Ctrl-C delivered as a signal, or an aborted `execute({ signal })` cancels a waiting prompt. The prompt shows the cursor again, turns raw mode off, and rejects with `signal.reason`. It no longer hangs, and the terminal is no longer left raw with the cursor hidden.
  - **Behavior change:** `runSteps()` sends `SIGTERM` to the running step's child on abort. Once it exits, it rejects with `signal.reason` and skips the remaining steps. A child still running 5 seconds later gets `SIGKILL`, so a step that ignores `SIGTERM` cannot hang the command. On Windows the child's whole process tree ends at once. Ctrl-C and `SIGTERM` no longer finish the step and exit `0`, and no longer print `exited with code null`.
  - **Behavior change:** inside a Crust command, a spinner or progress indicator's default `sigint: "exit"` handler leaves Ctrl-C to Crust. When the signal aborts, the indicator stops with `✗` and its current message, unless your own `stop()` in the same turn renders its final line, such as `bar.stop("error", "Cancelled")` in a `finally`. The frame no longer freezes, and your final line is no longer dropped. Under any other `SIGINT` listener the indicator stops the same way a turn after the signal and leaves ending the process to that listener. A `SIGINT` the process inherited as ignored stays ignored.
  - An action's default `stdout()`/`stderr()` line now erases a live spinner or progress frame first and redraws it below the line. Lines like `⠙ Running build (0/5)pkg-a: built` no longer appear.
  - `updateNotifier()` stops its registry check as soon as Ctrl-C or `SIGTERM` cancels the run, instead of waiting up to `timeoutMs`.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529)]:
  - @crustjs/utils@0.3.1

## 0.3.0

### Minor Changes

- [#592](https://github.com/chenxin-yan/crust/pull/592) [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `runSteps(steps, cwd, options?)` accepts `options.stderr` for non-fatal warnings, such as an editor that failed to open. Inside a Crust command, pass the action's `stderr` so warnings go through the invocation's output.
  
  **Behavior change:** without `options.stderr`, warnings are written to standard error through Crust's shared writer instead of `console.warn`, so replacing `console.warn` no longer captures them.

### Patch Changes

- [#523](https://github.com/chenxin-yan/crust/pull/523) [`d8f8062`](https://github.com/chenxin-yan/crust/commit/d8f8062ff67fb9ad31f8134b3ee59209325de75f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `git-init` step no longer writes a fallback `Crust <crust@scaffolded.project>` identity into the new repository's config. When `user.name` or `user.email` is not configured, the missing field is passed to the initial commit only, so later commits use the user's own identity. `configDir()`, `dataDir()`, `stateDir()`, and `cacheDir()` now ignore relative `XDG_*_HOME` values, as the XDG Base Directory spec requires, and fall back to the home-relative default.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#532](https://github.com/chenxin-yan/crust/pull/532) [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `packageManagerFromUserAgent` and `PackageManager` moved from `@crustjs/utils/process` to the new `@crustjs/utils/package-manager`, which does not load `child_process`, so `updateNotifier()` no longer pays for it at startup.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0

## 0.2.2

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.

## 0.2.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/utils@0.2.1

## 0.2.0

### Minor Changes

- [#467](https://github.com/chenxin-yan/crust/pull/467) [`7c80b75`](https://github.com/chenxin-yan/crust/commit/7c80b7502e6649ce431e33c2e1b2a1b81795b464) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add an optional `render` callback to `scaffold()` for using a template engine. It receives each text file's contents and `context`, may return a string or a promise, and replaces the built-in `{{key}}` interpolation. Binary files are still copied unchanged, and destination conflict and symlink checks still run before any file is rendered. Containment is rechecked after rendering and before each write to reject destination redirects introduced during rendering; these checks are not atomic protection against concurrent filesystem changes.

### Patch Changes

- Updated dependencies [[`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/utils@0.2.0

## 0.1.3

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/utils@0.1.0

## 0.1.2

### Patch Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Keep scaffold writes inside the destination: an existing destination file or ancestor directory symlink that resolves outside the (canonicalized) destination, or to a missing target, now throws before any file is written, so `conflict: "overwrite"` can no longer modify files elsewhere. `interpolate()` only substitutes own context properties, leaving `{{toString}}`-style placeholders unchanged. `runSteps()` accepts readonly step arrays.

## 0.1.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

## 0.1.0

### Minor Changes

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - `create-crust` can be launched with npm, pnpm, Bun, or Deno (`npm create crust`, `bunx create-crust`, `deno run -A npm:create-crust`). It ships a single minimal template with binary/runtime distribution choices; the modular template, template-selection prompt, and `--template` flag are removed.
  - Confirmed overwrites now reach the scaffolder instead of aborting. `create-crust .` in a non-empty directory asks before writing; `--overwrite`/`--no-overwrite` pre-answer the confirmation.
  - Scaffolded projects depend on TypeScript 7 (`^7.0.2`); generated `tsc --noEmit` scripts are unchanged.
  - `@crustjs/create` runs post-scaffold `command` steps through the platform shell (`/bin/sh` or `cmd.exe`) instead of Bun Shell. Windows `.cmd`/`.bat` install and Git shims work under Node's CVE-2024-27980 hardening.
  - The `getGitUser` and `isGitInstalled` exports are removed from `@crustjs/create`; callers needing them must query Git themselves.

- [#365](https://github.com/chenxin-yan/crust/pull/365) [`6ac32b5`](https://github.com/chenxin-yan/crust/commit/6ac32b5b4b1b10945d6ee410df8733ad87f45833) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `scaffold()` resolves a string `template` from the current working directory, exactly like `dest`. It no longer infers a package root from `process.argv[1]`. For templates shipped inside a generator package, use a module-relative `file:` URL such as `new URL("../templates/base", import.meta.url)`; a non-`file:` URL now fails with Node's standard `ERR_INVALID_URL_SCHEME` error.
  
  Template traversal lists files by path relative to the template directory instead of relying on `Dirent.parentPath`, so templates inside Yarn PnP zip archives copy into the destination instead of failing with `EACCES` at the filesystem root. Symlinked files are still skipped.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

## 0.0.7

### Patch Changes

- Updated dependencies [e298f11]
  - @crustjs/utils@0.0.3

## 0.0.6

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
  - @crustjs/utils@0.0.2

## 0.0.5

### Patch Changes

- 291048b: Fix `create-crust` dependency installation on Windows and run `command` steps through Bun Shell for cross-platform shell execution.

## 0.0.4

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- 4f4bddf: Add `isInGitRepo` utility to detect if a directory is inside an existing git repository.

  Updated `create-crust` to skip the "Initialize a git repository?" prompt when scaffolding inside an existing repo, preventing accidental nested `.git` directories.

## 0.0.3

### Patch Changes

- 55b588b: Update scaffold template path resolution to be package-root based for better generator DX.
  - In `@crustjs/create`, relative string `template` paths now resolve from the nearest package root discovered from `process.argv[1]` (instead of `process.cwd()`).
  - Absolute string paths are treated as-is, and `file:` URL templates remain supported.
  - Added coverage for package-root resolution and explicit error cases when no package root can be found.
  - Updated `create-crust` to use `template: "templates/base"`, aligned with package-root template resolution.

## 0.0.2

### Patch Changes

- 6e5d21d: Simplify `scaffold()` template resolution: remove `importMeta` option, accept `string | URL` for `template`.
  - `string` resolves relative to `process.cwd()`
  - `URL` must be a `file:` URL (use `new URL("../templates/base", import.meta.url)` for module-relative paths)
  - Added validation with clear error messages for missing directories, non-directory paths, and non-`file:` URLs

## 0.0.1

### Patch Changes

- 5110c83: Add `@crustjs/create` — a headless, zero-dependency scaffolding engine for building `create-xxx` tools.

  Provides `scaffold()` for template copying with `{{var}}` interpolation and dotfile renaming, `runSteps()` for declarative post-scaffold automation (install deps, git init, open editor, custom commands), and utilities for package manager detection and git user info.

  Refactor `create-crust` to use `@crustjs/create` as its scaffolding backend, replacing the inline implementation with the shared library (dogfooding).
