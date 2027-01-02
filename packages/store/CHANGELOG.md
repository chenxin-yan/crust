# @crustjs/store

## 0.8.4

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0

## 0.8.3

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.

## 0.8.2

### Patch Changes

- [#1010](https://github.com/chenxin-yan/crust/pull/1010) [`840cf99`](https://github.com/chenxin-yan/crust/commit/840cf99d6aeabc025caa74389f7ce36251e0a273) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Locked JSON stores now reject `write()`, `patch()`, and `update()` with `VALIDATION` instead of silently changing a retained unknown value such as `1e400` to `null`.

## 0.8.1

### Patch Changes

- Updated dependencies [[`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/utils@0.6.0

## 0.8.0

### Minor Changes

- [#940](https://github.com/chenxin-yan/crust/pull/940) [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
  - With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
  - Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
  - Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
  - `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
  - Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
  - Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.

## 0.7.0

### Minor Changes

- [#853](https://github.com/chenxin-yan/crust/pull/853) [`ca400e1`](https://github.com/chenxin-yan/crust/commit/ca400e1465c81290830160da6b2b4ee534712329) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createStore` takes its lock as a value, and a store without one is bundled without the locking code: a one-field store costs about 12 KB minified instead of 22 KB.
  
  - **Breaking:** `update()` and `patch()` exist only on a store with a lock. Import `fileLock` and pass `lock: fileLock()` to keep them, with the cross-process lock, the mutation queue, `{ signal }` and unknown-key preservation every store had before. A store without a lock has `read`, `safeRead`, `write` and `reset`: it replaces or removes its whole file atomically, writes only its declared keys, and of two writers the last wins.
  - **Breaking:** `strict: true` and `lockTimeout` are now `lock: strictLock({ timeoutMs })`, with the same locking guarantees. `pruneUnknown` is accepted only with a lock.
  - New `safeRead()` on every store reports `{ status: "missing" }`, `{ status: "valid", config }` or `{ status: "invalid", error }` instead of throwing, so a caller can tell a file that is absent from one that is wrong. A link to nothing is `invalid`, not `missing`.
  - New `required: true` on a core field: a file without the field is invalid, mutations reject leaving it out, and its type has no `undefined`.
  - New `store.filePath`, the file's absolute path.
  
  `telemetry()` keeps its saved preference in such a store instead of its own file code. A key it does not know beside a valid `telemetry` value is now ignored instead of making the file unreadable. `@crustjs/config` and the update notifier no longer carry the strict lock, about 6 KB minified less; the update notifier's cache takes no lock at all.

- [#855](https://github.com/chenxin-yan/crust/pull/855) [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `createStore`, and so `@crustjs/config`, throw `PATH` for a file name that ends in `.lock` or `.lock.recover`, in any case, such as `name: "notes"` with `format: { extension: "json.lock" }`; on Windows, also for such a name followed by dots or spaces, or one with a `:`. Such a file belongs to another store's lock, which a write of that store could delete. To upgrade, stop the processes that write the file, change `extension` to an accepted one, and move the file to match, such as `notes.json.lock` to `notes.json` for `extension: "json"`.

- [#866](https://github.com/chenxin-yan/crust/pull/866) [`f924470`](https://github.com/chenxin-yan/crust/commit/f92447078c50f03404a56c6e06395835468fdfc7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New entry `@crustjs/store/file`, for a package that owns a file's whole format: `lockedFile({ dirPath, name, format? })` keeps a whole file under the lock of `fileLock()`, and `strictFile({ dirPath, name, format?, timeoutMs? })` under the rules of `strictLock()`. Their verbs mean what they mean on a store: `read()` returns the file's object or `undefined`; `patch({ theme: "dark", legacy: undefined })` sets those keys, where `undefined` removes one, and keeps the file's other keys in their order; `update((current) => ({ ...current, count: 1 }))` writes the next whole document decided from the file under its lock, or nothing when it returns `undefined`; `remove()` deletes the file. Setting or returning only what the file already holds writes nothing: for JSON, values equal as JSON; with a format, the same values. The file is named, locked and written as a store's file is, and is bundled without the field code or the typed store's mutations.
  
  `@crustjs/config` and `@crustjs/auth` keep their files with it. A CLI that uses `@crustjs/config` and no `createStore` is about 5 KB minified smaller, and one that uses `@crustjs/auth` about 4 KB; a config CLI that also has a typed store is about 1 KB larger, 2 KB when the store takes a lock. Saving a JSON config or credentials file that holds a number JSON cannot write back, such as `1e400`, under a key the package does not own is now refused instead of rewriting it as `null`.

- [#855](https://github.com/chenxin-yan/crust/pull/855) [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** on Unix, a store with `strictLock()` now refuses to read a file that another user owns or that group or other users have any permission on, such as a credentials file restored from a backup with mode `0644`, also when the file cannot be opened, such as root's `0600` file. An operation that reads the file rejects with `PATH` (`details.reason: "file"`), `safeRead()` reports it as invalid, and `@crustjs/auth` throws `UnsafeStorageError`; run `chmod 600` on the file, or delete it. `reset()`, `write()` with `pruneUnknown`, and Auth's `resetCredentials()` without a `key` read nothing, so they still remove or replace it. A strict store's write no longer gives the new file the owner of the file it replaces: it is always the current user's.

- [#871](https://github.com/chenxin-yan/crust/pull/871) [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the types `ValueType` and `ValidationErrorDetails` are now `FieldType` and `StoreValidationErrorDetails`, so they no longer share a name with different types in `@crustjs/core`. Rename the imports; the types are unchanged.

- [#871](https://github.com/chenxin-yan/crust/pull/871) [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the lock timeout options are spelled like the other timeout options, with the unit. `withLock(path, fn, { timeout })` is now `{ timeoutMs }`, and `credentialStore({ lockTimeout })` from `@crustjs/auth/oauth` is now `{ lockTimeoutMs }`. Defaults and behaviour are unchanged, except that an invalid `lockTimeoutMs` throws `OAuthConfigError` (`invalid-option`) instead of Store's `DEFINITION` error. The old key is ignored, not rejected: TypeScript does not catch every old key; search option builders and spreads too, in TypeScript and JavaScript. The internal `runProcess()` option in `@crustjs/utils/process` is renamed the same way.

### Patch Changes

- [#881](https://github.com/chenxin-yan/crust/pull/881) [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a Standard Schema result of `{ issues: [] }` is a failure everywhere, as the Standard Schema specification defines it: only an absent or `undefined` `issues` is success. A schema that returns an empty `issues` list on success must return `{ value }` instead.
  
  - **`@crustjs/core`:** an argument or flag whose schema returns it fails with `VALIDATION` at `flags.<name>` (or `args.<name>`), and the action does not run. Before, the raw value reached the action. `bindText(..., { validate: true })` now refuses it too, and `parseValue()` and an `.output()` schema report it as one line, `Validation failed`.
  - **`@crustjs/utils`:** `normalizeStandardIssues([], prefix)` returns one issue, `{ message: "Validation failed", path }` at the prefix, instead of none.
  - **`@crustjs/prompts`:** a prompt whose `schema` returns it rejects the input with `Validation failed`. Before, the input was accepted.
  - **`@crustjs/store`:** a field whose schema returns it fails with the message `Validation failed` instead of an empty one.
  - **`@crustjs/env`:** a variable whose schema returns it is rejected. Before, its text was returned unvalidated.

- [#784](https://github.com/chenxin-yan/crust/pull/784) [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths are checked as the docs say: an app name of `.` or `..` is rejected by the directory helpers and by `createAuth()`, a Windows-style `dirPath` such as `C:\dir` is no longer accepted outside Windows, and `withLock` rejects a relative path with `PATH` instead of locking relative to the working directory. On Windows, a path rooted on the current drive, such as `\dir`, counts as relative for `dirPath`, `withLock` and the directory helpers.

- [#866](https://github.com/chenxin-yan/crust/pull/866) [`f924470`](https://github.com/chenxin-yan/crust/commit/f92447078c50f03404a56c6e06395835468fdfc7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `dirPath` whose last folder ends in `.json`, such as `configDir("acme.json")`, is accepted: the store no longer refuses it as a file's path.

- [#792](https://github.com/chenxin-yan/crust/pull/792) [`761cb4e`](https://github.com/chenxin-yan/crust/commit/761cb4e0b704186b743cfab411d1cc8d0b19ac59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A store that is not `strict` no longer leaves its lock file behind when reading it back on release fails for a moment: the read is tried again, as `withLock` already does, so the next write does not wait 10 seconds for the lock to look abandoned.

- [#784](https://github.com/chenxin-yan/crust/pull/784) [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Linux, `withLock` and strict stores read the process identity their lock records carry once per process instead of on every lock, which saves four file reads per lock.

- [#784](https://github.com/chenxin-yan/crust/pull/784) [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `withLock` and strict stores no longer leave their lock file behind when reading it back on release fails for a moment: the read is tried again, and a read that keeps failing rejects with `IO` instead of returning as if the lock were released.

- [#784](https://github.com/chenxin-yan/crust/pull/784) [`a338890`](https://github.com/chenxin-yan/crust/commit/a3388906c2bfd83b1b10048a34a5499a2ac11c67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A store with `pruneUnknown: true` no longer writes keys its `fields` do not declare when `write()`, `update()` or `patch()` is given them. On Windows, reading a store file that another process briefly holds open is retried for up to 2 seconds, as writing it already was, instead of failing with `IO`.

- [#855](https://github.com/chenxin-yan/crust/pull/855) [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `reset()` on a store with `fileLock()` that finds no store directory when it takes the lock now completes without deleting anything, instead of deleting the file without the lock, which could remove a file another process had just written.

- [#855](https://github.com/chenxin-yan/crust/pull/855) [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A store's temporary write file is named `.<random UUID>.tmp`, without the store file's name, so a store whose file name is near the filesystem's 255-byte limit can be written.

- [#855](https://github.com/chenxin-yan/crust/pull/855) [`9031470`](https://github.com/chenxin-yan/crust/commit/9031470e1d2525a076896d2f696463905770fd23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A write that cannot read the current file's owner and mode, for a reason other than the file not existing, now rejects with `IO` and leaves the file as it was, instead of replacing it with the default permissions.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0

## 0.6.0

### Minor Changes

- [#692](https://github.com/chenxin-yan/crust/pull/692) [`a02319d`](https://github.com/chenxin-yan/crust/commit/a02319d5fcfe494e707e795da269816e13772bf2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - String fields take `choices`, validation errors name their file, and the store reads a file the user controls safely.
  
  - A string field, scalar or array, may list `choices`: a literal tuple narrows its type to their union, `read()` and every mutation reject other values with `Expected one of: …` (never repeating the value), and a `default` outside them throws `DEFINITION`.
  - A `VALIDATION` error's first line names the store file (`Store validation failed (read) in <path>`), and its details gain `path`.
  - Behaviour change: the store reads only a regular file, or a symbolic link to one. A directory, FIFO or device at the path now rejects at once with `PATH` (`Store file is not a regular file: <path>`) instead of hanging or failing with `IO`.
  - Behaviour change: a store file larger than 16 MiB now rejects with `PATH` (`Store file is larger than 16 MiB: <path>`), read no further than the limit, and never replaced by a `write()` that keeps unknown keys, and a mutation that would write more than 16 MiB rejects with `VALIDATION` and leaves the file as it was.
  - A leading byte order mark is ignored instead of failing with `PARSE`.
  - The store's built module no longer imports a Node built-in at its top level; each function gets the built-ins it needs when it runs.
  - Behaviour change: a boolean field converts only the text `"true"`, `"1"`, `"false"` and `"0"`, on read and on write. Any other text, such as `"yes"`, now fails with `Expected boolean` instead of reading as `false`, as non-numeric text already failed a number field.

- [#732](https://github.com/chenxin-yan/crust/pull/732) [`440f7be`](https://github.com/chenxin-yan/crust/commit/440f7be6345346337b98bbc9971adc4ad35b1f66) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New `format: { extension, parse, stringify }` option of `createStore()`: a store file in a format other than JSON, such as TOML or INI, with a parser of your choice. The file is `<name>.<extension>`, and the lock, the atomic replace, the 16 MiB limit and validation work as for JSON. A waiter now also takes over a link left at the lock path once it is 10 seconds old, rather than following it and waiting forever.

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A field can be `{ raw: true }`: `read()` returns its value as the file's format parsed it, typed `unknown`, with no default, coercion or check, and a mutation writes any value that survives a JSON round trip (`undefined` removes it). Combining `raw` with another key is a compile error and throws `DEFINITION`.
  
  `StoreFileObject` is exported: an object as a store file holds it. A format's `stringify` now receives a `StoreFileObject` (it was typed `Record<string, unknown>`; the values are the same), and the store no longer treats what a format's `parse` returns as JSON: the fields it declares are checked, and every other key reaches `stringify` as `parse` returned it.

- [#679](https://github.com/chenxin-yan/crust/pull/679) [`a36c855`](https://github.com/chenxin-yan/crust/commit/a36c855a4448a0878928c67d64f2540f2148b39c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Stores can now hold credentials: a `strict` mode whose lock is never taken from a running process, and writes and resets that survive a power loss.
  
  - New `strict: true` option on `createStore()`, for a file that must not lose an update and must stay private. Its lock is never taken over from a process that may still run, however long it holds it; a waiter takes over only an owner that is provably gone (on Linux, same machine, boot and PID namespace with the process gone or its pid reused; on macOS and Windows, same platform and hostname with the process gone), serialized through `<name>.json.lock.recover`. Otherwise the mutation rejects with the new `LOCK` error after `lockTimeout` (new option, 40 seconds by default), whose details name the file, its owner, and the manual step. A strict store refuses a store file that is a symbolic link on every platform, and on Unix an existing directory that is a link, belongs to another user, or is writable by group or other users (for `read()` as well as mutations), with `PATH` and `details.reason` `"symlink"` or `"directory"`. `strict` implies `access: "private"`; combining it with another `access` throws `DEFINITION`. Every process that opens the file must set `strict`.
  - New `withLock(path, fn, { signal, timeout })` export: the same strict lock for work on a path that has no store document.
  - `write()`, `update()`, `patch()`, and `reset()` take an optional `{ signal }` (new `StoreMutationOptions` type). Aborting while the mutation still waits, behind earlier mutations of the same file or for its lock, rejects with `signal.reason` and changes nothing. Without a signal, the default lock behaves as before.
  - New `LOCK` error code, and an optional `reason` on `PATH` error details.
  - On Unix, every store now flushes the directory after renaming a write into place and after `reset()` deletes the file, and the parent of each directory it creates, so a write or reset that resolved survives a power loss, except while another process is creating the same new directories: only the creator of a directory flushes its entry. A failed flush rejects with `IO`. Windows has no directory flush.
  - The temporary file of a write is created exclusively.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createStore()` checks each field of a `fields` object typed as the wide `FieldsDef` for the `FIX_JSON_OUTPUT` constraint, as it does a literal one: such a field may be a schema whose output is not JSON data, so it is a compile error. The store keeps a copy of each field definition from `createStore()`, so changing the `fields` object afterwards does not reconfigure a live store.
  
  `update()` calls its updater with the current config even when a schema field named `then` holds a function, instead of waiting on it.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - JSON store files end with a newline (a store with a `format` writes what its `stringify` returns), and a mutation keeps the order of the keys already in the file, adding new keys after them. A `patch()` used to rewrite the file in the order of the field definitions, and the file had no final newline, so a file someone edited by hand changed shape on every write.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0

## 0.5.1

### Patch Changes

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

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529)]:
  - @crustjs/utils@0.3.1

## 0.5.0

### Minor Changes

- [#510](https://github.com/chenxin-yan/crust/pull/510) [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `tryCoerceNumber` returns `undefined` for empty or whitespace-only input instead of `0`. Store `type: "number"` fields reject a persisted blank string with a `VALIDATION` error instead of reading it as `0`, and `@crustjs/env` reports `PORT=""` as invalid for `type: "number"`, as documented.

### Patch Changes

- [#523](https://github.com/chenxin-yan/crust/pull/523) [`d8f8062`](https://github.com/chenxin-yan/crust/commit/d8f8062ff67fb9ad31f8134b3ee59209325de75f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `git-init` step no longer writes a fallback `Crust <crust@scaffolded.project>` identity into the new repository's config. When `user.name` or `user.email` is not configured, the missing field is passed to the initial commit only, so later commits use the user's own identity. `configDir()`, `dataDir()`, `stateDir()`, and `cacheDir()` now ignore relative `XDG_*_HOME` values, as the XDG Base Directory spec requires, and fall back to the home-relative default.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#522](https://github.com/chenxin-yan/crust/pull/522) [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Standard Schema without the optional `types` member now infers its output from the successful `validate()` result (awaited) instead of `unknown` in store fields, env variables, and schema-backed flags and arguments; declared `types.output` still wins. `defineEnv()` now rejects a literal default outside literal `choices` and an async `parse` at compile time, as `defineFlag()` does. A store schema whose output is not JSON data now fails with a `FIX_JSON_OUTPUT` message instead of "not assignable to type 'never'". `@crustjs/effect` exports the `HandlerInput` type that `service()` requires, and `@crustjs/core/tooling` exports `LocalValueBrand`.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0

## 0.4.4

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.

## 0.4.3

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/utils@0.2.1

## 0.4.2

### Patch Changes

- [#462](https://github.com/chenxin-yan/crust/pull/462) [`fe08f18`](https://github.com/chenxin-yan/crust/commit/fe08f1887a7b36e68741102c0c7d0586b5a12a35) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Treat store keys named like Object.prototype members (constructor, toString, __proto__) as ordinary own fields, so defaults apply and unknown keys survive patch round trips.
- Updated dependencies [[`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e), [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/utils@0.2.0

## 0.4.1

### Patch Changes

- [#411](https://github.com/chenxin-yan/crust/pull/411) [`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Depend on the published `@crustjs/utils` package instead of inlining its sources into the bundle.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/utils@0.1.0

## 0.4.0

### Minor Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: Return successful schema output on reads without writing, and validate/resolve current state before calling update callbacks. Use write or patch to initialize or repair invalid state. Reject undefined mutations for defaulted core fields while retaining optional fields and schema-owned defaults. Normalize cyclic serialization failures as field-scoped VALIDATION errors.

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

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: tighten store definitions, persistence, and errors.
  
  - `name` is required; pass `name: "config"` to retain the former implicit `config.json` path.
  - Schema-backed fields use `{ schema }`; `field()` and `FieldOptions` are removed. Migrate `field(Port, { default: 3000 })` to `{ schema: Port.default(3000) }`. Schemas own validation, transformations, defaults, and optionality: mixing `schema` with `default` or `validate` throws `DEFINITION`. `type` no longer coerces schema inputs; put coercion in the schema (for example, `z.coerce.number()`). Field types follow schema `InferOutput`, including recursively JSON-compatible named interfaces. Schema defaults materialize on `read()`, before `update()` callbacks, and before `patch()` merges.
  - Core fields require a primitive `type`; persisted values still mismatching after coercion and non-finite numbers fail with `VALIDATION`.
  - Field `validate` functions are typed to return `void` or `{ value }`; transformed values must match the declared type and are checked at runtime. Other return shapes are now ignored instead of throwing `TypeError`. Throw an error to reject a value.
  - `write()`, `update()`, and `patch()` return the config they persisted, including schema transforms. They reject values JSON would alter: `NaN`, `Infinity`, `-0`, sparse arrays, and `undefined` object properties.
  - `CrustStoreError.withCause()` is replaced by an optional final `cause` constructor argument. `DEFINITION` errors carry no details; `DefinitionErrorDetails` is removed.
  - Non-object persisted JSON roots (strings, numbers, arrays, or `null`) fail with `PARSE` instead of crashing or silently resetting to defaults.
  - Non-string `dirPath`, `name`, or `appName` inputs from untyped callers produce `TypeError` instead of `CrustStoreError("PATH")`.

## 0.2.0

### Minor Changes

- 87c371f: Add an `access` option to `createStore` for controlling persistence visibility.

  Config/state stores that hold secrets (tokens, API keys) can now be persisted
  owner-only on Unix without relying on the process `umask` by setting
  `access: "private"`. This maps to `0600` for the persisted file and `0700` for
  the parent directory when the store creates it. The only built-in presets are
  `"default"` and `"private"`; advanced callers can pass explicit Unix permission
  bits with `access: { file, directory }` for group-readable or public non-secret
  stores.

  The requested file bits are enforced exactly on the temp file before the atomic
  rename, so the persisted file is never momentarily group/other-readable.
  Directory bits are applied only when a write creates the directory;
  pre-existing directories are left untouched. Permission bits are a no-op on
  Windows. When omitted, behavior is unchanged (platform default).

  ```ts
  createStore({
    dirPath: configDir("my-cli"),
    name: "auth",
    fields: { token: { type: "string" } },
    access: "private",
  });
  ```

### Patch Changes

- e298f11: Stop forcing `@standard-schema/spec` onto consumers that only use the dependency-free utilities.

  `@crustjs/utils` declared `@standard-schema/spec` as a hard `dependency`, but it is only referenced by the `@crustjs/utils/schema` subpath. Consumers that use only the type primitives or `resolveSourceDir` (`@crustjs/core`, `@crustjs/create`, `@crustjs/skills`) were forced to install `@standard-schema/spec` they never reference — a ~72% install-size increase on `@crustjs/core`.

  - **`@crustjs/utils`** — `@standard-schema/spec` moves from `dependencies` to an optional `peerDependency`. `@crustjs/utils` now propagates no runtime dependencies. Consumers of the `@crustjs/utils/schema` subpath must provide `@standard-schema/spec` themselves (it is a types-only, zero-runtime package, so an optional peer is sufficient).
  - **`@crustjs/store`** — adds `@standard-schema/spec` as a direct dependency, since it consumes the Standard Schema type aliases re-exported from `@crustjs/utils/schema`. `@crustjs/validate` already declared it directly. No public API change to either package.

- Updated dependencies [e298f11]
  - @crustjs/utils@0.0.3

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

- d08439a: Internal refactor: `ValueType`, `ResolvePrimitive`, and string coercion now use shared `@crustjs/utils` primitives with no consumer-visible behavior change.
- Updated dependencies [0dc69b1]
- Updated dependencies [d08439a]
  - @crustjs/utils@0.0.2

## 0.1.0

### Minor Changes

- 3421dbf: `field()` moved from `@crustjs/validate` to `@crustjs/store`.

  The Standard-Schema-first store-field factory previously lived in
  `@crustjs/validate` for historical reasons — the introspection layer used
  to live inside validate before `@crustjs/schema-utils` was extracted (see
  TP-017). Now that schema-utils exists as a shared internal package, the
  factory that produces a store `FieldDef` belongs in the package that owns
  `FieldDef`.

  ### Migration

  ```ts
  // Before
  import { field } from "@crustjs/validate";

  // After
  import { field } from "@crustjs/store";
  ```

  No behaviour change. Same Standard Schema input, same `FieldDef` output,
  same per-field async `validate` adapter.

  ### `@crustjs/validate` (major) — public surface reduced

  The locked TP-014 root surface shrinks from **8 functions to 7**:

  | Removed               | Replacement                                          |
  | --------------------- | ---------------------------------------------------- |
  | `field`               | `import { field } from "@crustjs/store"`             |
  | `FieldOptions` (type) | `import type { FieldOptions } from "@crustjs/store"` |

  The remaining 7 functions (`arg`, `flag`, `commandValidator`, `parseValue`,
  `validateStandard`, `validateStandardSync`, `isStandardSchema`) are
  unchanged.

  ### `@crustjs/store` (minor) — new schema-driven API

  `@crustjs/store` now exports `field()` and `FieldOptions` from its root.
  Schema-derived field defaults, descriptions, and the per-field validator
  are derived in one call:

  ```ts
  import { configDir, createStore, field } from "@crustjs/store";
  import { z } from "zod";

  const store = createStore({
    dirPath: configDir("my-cli"),
    fields: {
      theme: field(z.enum(["light", "dark"]).default("light")),
      port: field(z.number().int().min(1).default(3000)),
    },
  });
  ```

  `field()` throws `CrustStoreError("DEFINITION")` (with `details.vendor`)
  on non-Standard-Schema input or when the CLI type cannot be inferred from
  an unknown vendor — previously this was `CrustError("DEFINITION")`. Catch
  the new error class when porting:

  ```ts
  // Before
  import { CrustError } from "@crustjs/core";
  try { field(opaque); } catch (err) { if (err instanceof CrustError) … }

  // After
  import { CrustStoreError } from "@crustjs/store";
  try { field(opaque); } catch (err) { if (err instanceof CrustStoreError) … }
  ```

  `@crustjs/store` gains a runtime dependency on `@crustjs/schema-utils`
  (internal workspace package, ~6.7 KB gzipped). Store consumers who never
  call `field()` still ship this dependency.

- ac049c8: Schema-driven transforms in `field()` now persist on `write`, `update`,
  and `patch`. On `read`, the schema still validates the persisted value
  but its transform output is discarded — the returned value matches what
  is on disk.

  - `field(z.string().transform(s => s.trim()))` now writes the **trimmed**
    value to disk on `store.write({ name: "  hi  " })`. Same for `update`
    and `patch`.
  - A write-time **read-stability guard** rejects transforms whose output
    the schema would reject on a subsequent read. For example,
    `field(z.string().transform(s => s.length))` (string in, number out)
    fails with `CrustStoreError("VALIDATION")` tagged
    `read-unstable transform`. Nothing is written.
  - Hand-rolled `validate: (v) => { ... }` callbacks that return `void`
    remain validation-only and are unaffected.

  ### Behavior change (pre-1.0 minor break)

  If you use `field(schemaWithTransform)` today, existing on-disk values
  **survive unchanged** on the next `read()` — no automatic migration.
  The first subsequent `write` / `update` / `patch` canonicalizes the
  value through the transform.

  Concrete: a store with `field(z.string().transform(s => s.trim()))` that
  has `{ name: "  hi  " }` on disk will:

  1. `await store.read()` → `{ name: "  hi  " }` (untouched)
  2. `await store.write({ name: "  hi  " })` → file becomes `{ name: "hi" }`

  ### Type contract widening

  `FieldDef.validate` widens from `(value: V) => void | Promise<void>` to
  `(value: V) => void | Promise<void> | { value: unknown } | Promise<{ value: unknown }>`.
  The new shapes are additive — `void`-returning validators are unchanged.

### Patch Changes

- 3421dbf: Fix two `@crustjs/store` bugs around the validator contract.

  **1. `field({ default: undefined })` is now honored.**

  The implementation previously checked both `"default" in opts` **and**
  `opts.default !== undefined`, silently dropping an explicitly-passed
  `undefined` default and falling back to schema extraction. This
  contradicted both the inline comment ("we never use `=== undefined` as a
  sentinel") and the `D extends InferOutput<S>` overload contract, which
  allows `D = undefined` for optional schemas. The `!== undefined` clause
  has been removed; `"default" in opts` is now the sole sentinel for
  "caller explicitly set a default".

  ```ts
  // Now correctly honored:
  field(z.string().optional().default("fallback"), { default: undefined });
  // → default: undefined  (not "fallback")
  ```

  **2. `FieldDef.validate` fail-fast guard no longer misclassifies as `VALIDATION`.**

  The migration guard that throws `TypeError` when a validator returns a
  value (legacy `{ ok, issues }` shape) previously ran _inside_ the same
  `try/catch` block that captures legitimate validation rejections —
  silently re-wrapping the programming error as
  `CrustStoreError("VALIDATION")`. Consumers branching on `err.code ===
"VALIDATION"` could not distinguish a caller bug from a bad config value.

  The guard now runs **outside** the `try` block, so:

  - Buggy validators returning a value surface as `TypeError` (programming
    error, propagates up).
  - User code that legitimately throws `TypeError` from inside their
    validator is still collected as a regular validation issue, unchanged.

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

- Updated dependencies [3421dbf]
  - @crustjs/schema-utils@0.0.1

## 0.0.4

### Patch Changes

- e9a591a: Redesign store to use fields-based API with per-field validation
  - Replaced `defaults` option with `fields` containing `type`, `default` (optional), and `validate` (optional)
  - Fields without `default` are typed as `T | undefined` and skip validation when undefined
  - Fields with `default` are typed as their primitive type (guaranteed present)
  - Removed top-level `validator` option from `CreateStoreOptions`
  - `patch` now uses `Partial<T>` (shallow) instead of `DeepPartial<T>`
  - Validation runs on `read`, `write`, `update`, and `patch` operations
  - Per-field validation collects all issues before throwing single `CrustStoreError("VALIDATION")`
  - Renamed `storeValidator`/`storeValidatorSync` to `field`/`fieldSync` for less verbose DX

## 0.0.3

### Patch Changes

- 7f710b9: Redesign store API from field-definition schema to object-default schema. Add `dataDir`, `stateDir`, `cacheDir` XDG path helpers alongside `configDir`. Add `patch()` method for deep partial updates, `validate` option for pre-write validation, and `pruneUnknown` option for controlling unknown key behavior. Remove `FieldDef`, `FieldsDef`, `InferStoreConfig`, and `ValueType` types.
- 46a4107: Redesign validate interfaces around Standard Schema v1. Rename `withZod`/`withEffect` to `commandValidator`. Add `@crustjs/validate/standard` entrypoint with provider-agnostic prompt and store validation adapters (`promptValidator`, `parsePromptValue`, `storeValidator`). Re-export prompt/store adapters from `/zod` and `/effect` entrypoints. Replace store `validate` option with result-based `validator` contract (`StoreValidator<T>`) and run validation on `read` in addition to write paths. Add `ValidationErrorDetails` with structured `issues` to store errors.

## 0.0.2

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.

## 0.0.1

### Patch Changes

- eb7e198: Replace defaults/validate API with declarative fields-based API for type-safe config persistence. Replace appName/filePath with dirPath + exported configDir() helper. Add support for multiple named JSON files via name option. Remove VALIDATION error code and validate function.
