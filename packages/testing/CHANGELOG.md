# @crustjs/testing

## 0.2.1

### Patch Changes

- Updated dependencies [[`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54)]:
  - @crustjs/core@0.8.0
  - @crustjs/prompts@0.5.0

## 0.2.0

### Minor Changes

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

- [#721](https://github.com/chenxin-yan/crust/pull/721) [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute()` and `runInteractive()` both take argv, run it through `execute()`, and resolve to `{ stdout, stderr, exitCode }`. Their `env` option replaces the whole process environment for the run. See [Testing](https://crustjs.com/docs/guide/testing). **Breaking:** `runInteractive(app, argv, options)` replaces `runInteractive(app, path, input, options)`, captured text keeps its final newline, `env` replaces `process.env` instead of feeding flags' `env` fallbacks, and core's `run()` and `execute()` no longer take an `env` option.
  
  - `runInteractive(app, argv, options)` runs argv on a fake terminal, as a user types it. `done` resolves to `{ stdout, stderr, exitCode }` and never rejects: a failure is its rendered error and exit code. For a typed result, call `app.run(path, input)`.
  - The handle gains `resize(columns, rows)`, which resizes the terminal and emits `resize`, and `cancel()`, which cancels the run as Ctrl-C does (exit code 130). A `waitFor()` that times out cancels the run too, so a failing test does not leave the environment replaced. `keys()` takes named keys and `ctrl+<letter>` only, so `keys("entr")` is a compile error instead of a run-time throw.
  - Captured `stdout` and `stderr` are exactly what was written: `stdout("a")` captures `"a\n"`.
  - `env` replaces `process.env` for the run and restores it afterwards, so settings, config and state directories, app code reading `process.env`, and child processes read only these variables too. `{}` is an empty environment, `{ ...process.env, NAME: "value" }` changes one variable, and an `undefined` value is left out. The new `cwd` option sets the working directory the same way. A run that replaces either while another run is active throws.
  - `withEnv(env, fn)` runs `fn` with the environment replaced and keeps its result's type, for typed `app.run()` tests: `await withEnv({}, () => app.run(["deploy"], input))`.
  - Core: the `env` option of `run()` and `execute()` is removed. Flags' `env` fallbacks read `process.env`; isolate a test with `withEnv()` or the helpers' `env` option.
  - `@crustjs/prompts/testing`: `createPromptIO()` gains `resize(columns, rows)`, and its output reports `rows` (24 at first).

### Patch Changes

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

- [#709](https://github.com/chenxin-yan/crust/pull/709) [`3532754`](https://github.com/chenxin-yan/crust/commit/3532754d69a5372e655c1f8ecd26b123fe07934c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute(app, argv)` now accepts every app under `exactOptionalPropertyTypes`. It takes core's `ExecuteOptions` instead of a copy of its members, and its own `env` and `raw` options accept an explicit `undefined`.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f)]:
  - @crustjs/prompts@0.4.0
  - @crustjs/core@0.7.0

## 0.1.8

### Patch Changes

- [#663](https://github.com/chenxin-yan/crust/pull/663) [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `captureExecute()` and `runInteractive()` return plain text on a developer's terminal and on CI alike, and `runInteractive()` can answer `confirm()` under `CI`.
  
  - `captureExecute()` and `runInteractive()` return plain `stdout` and `stderr` even when the test runner's stdout is a terminal or `FORCE_COLOR` is set, as runners such as Jest and `bun test --parallel` do for their workers on a color terminal: they strip ANSI escape sequences, like `@oclif/test` and `@inquirer/testing`. Pass `{ raw: true }` to keep them: `captureExecute(app, argv, { raw: true })`, `runInteractive(app, path, input, { raw: true })`.
  - `captureExecute()` and `runInteractive()` take an `env` option that replaces `process.env` for flags' `env` fallbacks, so a result need not depend on the developer's shell: `captureExecute(app, argv, { env: { API_TOKEN: "t" } })`, or `{ env: {} }` for none.
  - `confirm()` prompts on a terminal injected with `withTerminalIO()`, such as `runInteractive()`'s fake terminal, even when `CI` is set, so interactive confirm tests pass on GitHub Actions. A real terminal under `CI` still fails with `ConfirmationRequiredError`.
  - `runInteractive().done` resolves with the command's typed `run()` outcome: `result`, `stdout`, and `stderr` (without prompt frames). It still rejects with a failed outcome's error. `ShapeRunOutcome` is now exported from `@crustjs/core`.
  
  **Behavior change:** `captureExecute()` and `runInteractive()` strip escape codes unless `raw` is set.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.

## 0.1.7

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#515](https://github.com/chenxin-yan/crust/pull/515) [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `runInteractive()` exposes the action's `stdout()` output through a new `stdout()` method on the returned handle, joined with newlines like `RunOutcome.stdout`. `done` is unchanged.
- Updated dependencies [[`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`1a688e6`](https://github.com/chenxin-yan/crust/commit/1a688e64357a522fbd9add9cd6054b102a517f11), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6)]:
  - @crustjs/core@0.6.0
  - @crustjs/prompts@0.3.0

## 0.1.6

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Require a caret-compatible `@crustjs/prompts` peer (a caret range on the current `@crustjs/prompts` release instead of `0.x`), so installs no longer accept prompts releases older than 0.2.0 that lack the `withTerminalIO` and `@crustjs/prompts/testing` APIs `@crustjs/testing/interactive` imports.

## 0.1.5

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.

## 0.1.4

### Patch Changes

- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0

## 0.1.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

## 0.1.0

### Minor Changes

- [#355](https://github.com/chenxin-yan/crust/pull/355) [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Make core `run()` quiet and captured by default. Every `RunOutcome` includes `stdout` and `stderr`; completed outcomes carry the typed action result, finished outcomes identify the Extension, and failed outcomes retain the original escaping error and partial output after cleanup. Invocation failures now resolve to `failed` instead of rejecting. Optional IO callbacks forward live output once while retaining capture. `execute()` remains the streaming terminal adapter with error presentation and exit codes.
  
  Remove `captureRun` and `CapturedRun` from `@crustjs/testing`: call `app.run(path, input)` directly. Keep `captureExecute` for terminal semantics. `runInteractive` explicitly propagates failed core outcomes through `done` and `waitFor`, including primitive thrown values.

- [#142](https://github.com/chenxin-yan/crust/pull/142) [`c679228`](https://github.com/chenxin-yan/crust/commit/c679228436d00a398c103142762ee89381e44836) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Introduce `@crustjs/testing`: application testing helpers with captured output and fake interactive terminals.
  
  - `captureExecute(app, argv)` drives terminal `execute()` in-process, capturing exit codes (`0`/`1`/`130`), Extension error rendering, and cancellation without subprocesses. It restores `process.exitCode` after capture; `CapturedExecute` names the result. `CaptureIO` and `ExecutableApp` expose the capture contracts.
  - `runInteractive(app, path, input?)`, exported from `@crustjs/testing/interactive`, provides a fake terminal for prompts and progress indicators. Named keys autocomplete via `keys()` (control keys and printable characters also work); `waitFor()` and `screen()` observe shared prompt/spinner/progress output. `InteractiveRun` names the harness. Failed core outcomes reject `done` and unmatched `waitFor` calls with their original errors; ordinary capture uses core `app.run()`.
  
  `@crustjs/core` (`^0.2.0` for this release) is a required peer. `@crustjs/prompts` is an optional peer used only by `@crustjs/testing/interactive`; the root entry point imports nothing from it. `@crustjs/progress` is not a peer: progress output reaches the fake terminal through the ambient `withTerminalIO` scope. TypeScript `^7.0.0` is an optional peer. Supported runtimes are Bun 1.3.14+, Node.js 22+, and Deno 2.8+; the package is marked side-effect free.

### Patch Changes

- Updated dependencies [[`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`38e7298`](https://github.com/chenxin-yan/crust/commit/38e7298954c60ec0a45dcfa830b515b2bc32ece0), [`59b8ec6`](https://github.com/chenxin-yan/crust/commit/59b8ec6ae3eae3da450d3297e375fee057296379), [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996), [`37a4ae1`](https://github.com/chenxin-yan/crust/commit/37a4ae15d7cc635406ad2f7643afaad6d7391e75), [`72b462e`](https://github.com/chenxin-yan/crust/commit/72b462e110c421ce453b7a2f81ef0e284f908607), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95)]:
  - @crustjs/core@0.2.0
